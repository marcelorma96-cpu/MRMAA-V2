-- UnoMesa · Actualización de suscripciones
-- Ejecutar este archivo completo en el SQL Editor del proyecto existente de UnoMesa.
-- Instala únicamente las migraciones de esta serie que faltan, en orden, en una sola transacción.
-- Las migraciones previas de la app (incluidas 55 y 56) deben estar instaladas.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
-- Serializa dos instalaciones simultáneas del paquete.
select pg_advisory_xact_lock(830211658, 76);

-- 76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql
DO $unomesa_install_76$
BEGIN
  IF to_regprocedure('public.v2_apple_prepare(uuid,uuid,uuid)') IS NULL THEN
    EXECUTE $unomesa_script_76$
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
 if to_regprocedure('public.v2_store_prepare(uuid,uuid,text,text,uuid)') is null or
    to_regprocedure('public.v2_store_apply(uuid,uuid,text,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean)') is null or
    to_regprocedure('public.v2_branch_apply_capacity(uuid,uuid,text,text,integer)') is null then
  raise exception 'Se requieren las migraciones 55 y 56 de facturación.';
 end if;
end $$;

-- Latest verified sandbox state. This table is deliberately absent from the
-- commercial billing, plan/feature limits, branch entitlement and deletion RPCs.
create table if not exists public.v2_apple_sandbox_accounts (
 restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
 external_subscription_id text not null unique,
 product_id text not null,
 plan_code text not null check (plan_code in ('basic','intermediate','advanced')),
 billing_cycle text not null check (billing_cycle in ('month','year')),
 is_active boolean not null,
 is_ended boolean not null,
 verified_until timestamptz not null,
 cancel_at_period_end boolean not null,
 capacity integer not null check (capacity between 1 and 95),
 scheduled_product_id text,
 checked_at timestamptz not null default now()
);
-- Old versions shared a single billing account row across environments. Snapshot
-- it only at the moment a verified live subscription replaces that legacy binding.
create table if not exists public.v2_apple_legacy_test_bindings (
 restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
 payment_account jsonb not null,
 archived_at timestamptz not null default now()
);
alter table public.v2_apple_sandbox_accounts enable row level security;
alter table public.v2_apple_legacy_test_bindings enable row level security;
revoke all on public.v2_apple_sandbox_accounts, public.v2_apple_legacy_test_bindings from public, anon, authenticated, service_role;
grant select on public.v2_apple_sandbox_accounts to service_role;

-- Copy original functions before replacing their bodies. Keeping the original OIDs
-- preserves dependencies from existing RLS policies, triggers and SQL expressions.
do $$
declare signature text; source_oid regprocedure; base_name text; new_name text;
begin
 foreach signature in array array[
  'v2_store_prepare(uuid,uuid,text,text,uuid)',
  'v2_store_apply(uuid,uuid,text,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean)',
  'v2_account_billing(uuid)','v2_billing_source(uuid)','v2_branch_capacity(uuid)',
  'v2_billing_can_write_single(uuid)','v2_trial_access_allowed_single(uuid)',
  'v2_plan_has_schedules(uuid)','v2_plan_user_limit(uuid)','v2_retention_delete(uuid)'
 ] loop
  source_oid:=to_regprocedure('public.'||signature);
  if source_oid is null then continue; end if;
  base_name:=split_part(signature,'(',1);
  if base_name='v2_retention_delete' and pg_get_function_result(source_oid)<>'jsonb' then continue; end if;
  new_name:=base_name||'_before_76';
  if to_regprocedure('public.'||replace(signature,base_name,new_name)) is null then
   execute replace(pg_get_functiondef(source_oid),'CREATE OR REPLACE FUNCTION public.'||base_name||'(',
                                                'CREATE OR REPLACE FUNCTION public.'||new_name||'(');
  end if;
  execute format('revoke all on function public.%s from public,anon,authenticated,service_role',replace(signature,base_name,new_name));
 end loop;
end $$;

-- A neutral appAccountToken must not silently follow a change of business
-- owner while an App Store purchase is pending. Legacy paid identities already
-- have their owner in the original payment account. Never rotate a shared token.
create table if not exists public.v2_apple_identity_owners (
 restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null
);
alter table public.v2_apple_identity_owners enable row level security;
revoke all on public.v2_apple_identity_owners from public,anon,authenticated,service_role;

create table if not exists public.v2_apple_checkout_intents (
 restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, attempt uuid not null,
 expires_at timestamptz not null, released_at timestamptz
);
alter table public.v2_apple_checkout_intents enable row level security;
revoke all on public.v2_apple_checkout_intents from public,anon,authenticated,service_role;
grant select on public.v2_apple_checkout_intents to service_role;

create or replace function public.v2_apple_prepare(p_restaurant uuid,p_owner uuid,p_lease uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts; token uuid;
begin
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if r.id is null or r.billing_parent_id is not null or p_owner is null or r.owner_id is distinct from p_owner
    or r.access_status in ('suspended','deleted') or public.v2_billing_exempt(p_restaurant) is not false then
  raise exception 'STORE_ACCESS';
 end if;
 if not exists(select 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease) then
  raise exception 'STORE_LOCK';
 end if;
 select * into a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if r.lemon_subscription_id is not null or r.stripe_subscription_id is not null or
    exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant and c.expires_at>now()) or
    (a.restaurant_id is not null and (a.provider is distinct from 'apple' or a.owner_id is distinct from p_owner)) then
  raise exception 'STORE_PROVIDER_CONFLICT';
 end if;

 -- Stable Apple appAccountToken. Opening or cancelling a sheet does not claim a
 -- provider, create a paid account or decide between sandbox and production.
 insert into public.v2_store_identity(restaurant_id) values(p_restaurant) on conflict(restaurant_id) do nothing;
 select account_token into strict token from public.v2_store_identity where restaurant_id=p_restaurant;
 insert into public.v2_apple_identity_owners(restaurant_id,owner_id) values(p_restaurant,p_owner)
  on conflict(restaurant_id) do nothing;
 if not exists(select 1 from public.v2_apple_identity_owners i where i.restaurant_id=p_restaurant and i.owner_id=p_owner) then
  raise exception 'STORE_OWNER_CHANGED';
 end if;
 return token;
end $$;

-- Hold a competing checkout only while the user is deciding in StoreKit.
-- Apple retries are allowed. Cancellation uses an exact attempt token so a
-- delayed response cannot release the hold belonging to a newer sheet.
create or replace function public.v2_apple_open_intent(p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare token uuid;
begin
 if p_attempt is null then raise exception 'APPLE_ATTEMPT'; end if;
 token:=public.v2_apple_prepare(p_restaurant,p_owner,p_lease);
 insert into public.v2_apple_checkout_intents(restaurant_id,owner_id,attempt,expires_at)
 values(p_restaurant,p_owner,p_attempt,now()+interval '15 minutes')
 on conflict(restaurant_id) do update set owner_id=excluded.owner_id,attempt=excluded.attempt,
  expires_at=excluded.expires_at,released_at=null;
 return token;
end $$;

create or replace function public.v2_apple_release_intent(p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner for update;
 if not found or not exists(select 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease)
  then raise exception 'STORE_LOCK'; end if;
 update public.v2_apple_checkout_intents set released_at=coalesce(released_at,now())
  where restaurant_id=p_restaurant and owner_id=p_owner and attempt=p_attempt;
 return found;
end $$;

create or replace function public.v2_apple_guard_provider_checkout() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.provider='apple' then return new; end if;
 -- The existing Lemon and Google prepare/pin operations both write this table.
 -- Serialize with the same restaurant row held by Apple prepare and apply.
 perform 1 from public.v2_restaurants where id=new.restaurant_id for update;
 if exists(select 1 from public.v2_apple_checkout_intents i where i.restaurant_id=new.restaurant_id
   and i.released_at is null and i.expires_at>now()) then raise exception 'APPLE_CHECKOUT_PENDING'; end if;
 return new;
end $$;
revoke all on function public.v2_apple_guard_provider_checkout() from public,anon,authenticated,service_role;
create or replace trigger v2_apple_guard_provider_checkout before insert or update of provider,mode
on public.v2_payment_accounts for each row execute function public.v2_apple_guard_provider_checkout();

create or replace function public.v2_store_prepare(p_restaurant uuid,p_owner uuid,p_provider text,p_mode text,p_lease uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
 if p_provider='apple' then
  return public.v2_apple_prepare(p_restaurant,p_owner,p_lease);
 end if;
 return public.v2_store_prepare_before_76(p_restaurant,p_owner,p_provider,p_mode,p_lease);
end $$;

create or replace function public.v2_store_apply(
 p_restaurant uuid,p_lease uuid,p_provider text,p_mode text,p_external text,p_reference text,
 p_product text,p_plan text,p_cycle text,p_active boolean,p_until timestamptz,p_cancel boolean,
 p_replace boolean default false,p_ended boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
 if p_provider='apple' and p_mode='test' then raise exception 'USE_VERIFIED_APPLE_SANDBOX'; end if;
 return public.v2_store_apply_before_76(p_restaurant,p_lease,p_provider,p_mode,p_external,p_reference,
  p_product,p_plan,p_cycle,p_active,p_until,p_cancel,p_replace,p_ended);
end $$;

create or replace function public.v2_apple_apply(
 p_restaurant uuid,p_lease uuid,p_account_token uuid,p_mode text,p_external text,p_reference text,
 p_product text,p_plan text,p_cycle text,p_active boolean,p_until timestamptz,p_cancel boolean,
 p_replace boolean,p_ended boolean,p_capacity integer,p_scheduled_product text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
 r public.v2_restaurants;
 a public.v2_payment_accounts;
 current_external text;
 token uuid;
 applied boolean;
begin
 if p_mode is null or p_mode not in ('test','live') or p_capacity is null or p_capacity not between 1 and 95 or
    p_plan is null or p_plan not in ('basic','intermediate','advanced') or p_cycle is null or p_cycle not in ('month','year') or
    p_external is null or p_external !~ '^[0-9]{1,40}$' or p_reference is null or p_reference !~ '^[0-9]{1,40}$' or
    p_product is distinct from (case when p_capacity=1 then 'com.unomesa.'||p_plan||'.'||p_cycle else
       case when p_plan='advanced' and p_cycle='month' then 'com.unomesa.advanced.branches'||p_capacity||'.month' end end) or
    p_product is null or p_active is null or p_until is null or not isfinite(p_until) or p_cancel is null or p_replace is null or p_ended is null then
  raise exception 'APPLE_PRODUCT_OR_PROOF';
 end if;
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if r.id is null or r.billing_parent_id is not null or r.owner_id is null or r.access_status in ('suspended','deleted')
   or public.v2_billing_exempt(p_restaurant) is not false then raise exception 'STORE_ACCESS'; end if;
 if not exists(select 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease) then
  raise exception 'STORE_LOCK';
 end if;
 select account_token into token from public.v2_store_identity where restaurant_id=p_restaurant;
 if token is null or token is distinct from p_account_token then raise exception 'APPLE_ACCOUNT_TOKEN'; end if;
 select * into a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if r.lemon_subscription_id is not null or r.stripe_subscription_id is not null or
    exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant and c.expires_at>now()) or
    (a.restaurant_id is not null and (a.provider is distinct from 'apple' or a.owner_id is distinct from r.owner_id)) then
  raise exception 'STORE_PROVIDER_CONFLICT';
 end if;

 -- A pre-76 Apple binding may use its already verified owner. All neutral
 -- intents must instead match the owner who first received the StoreKit token.
 if not exists(select 1 from public.v2_apple_identity_owners i where i.restaurant_id=p_restaurant and i.owner_id=r.owner_id) then
  if a.provider is distinct from 'apple' or a.owner_id is distinct from r.owner_id
    or exists(select 1 from public.v2_apple_identity_owners i where i.restaurant_id=p_restaurant) then
   raise exception 'STORE_OWNER_CHANGED';
  end if;
 end if;

 if p_mode='test' then
  select external_subscription_id into current_external from public.v2_apple_sandbox_accounts where restaurant_id=p_restaurant for update;
  if current_external is null and a.provider='apple' and a.mode='test' then current_external:=a.external_subscription_id; end if;
  if current_external is not null and current_external<>p_external and not p_replace then return false; end if;

  -- Bind an original transaction once to its owning tenant in its signed Apple
  -- environment. This also populates the existing background reconciliation queue.
  insert into public.v2_store_purchases(provider,mode,external_id,restaurant_id,purchase_reference,
    product_id,is_ended,verified_until,checked_at)
   values('apple','test',p_external,p_restaurant,p_reference,p_product,p_ended,p_until,now())
   on conflict(provider,mode,external_id) do update set purchase_reference=excluded.purchase_reference,
    product_id=excluded.product_id,is_ended=excluded.is_ended,verified_until=excluded.verified_until,checked_at=now()
   where public.v2_store_purchases.restaurant_id=excluded.restaurant_id;
  if not found then raise exception 'STORE_ALREADY_CLAIMED'; end if;
  insert into public.v2_apple_sandbox_accounts(restaurant_id,external_subscription_id,product_id,plan_code,
    billing_cycle,is_active,is_ended,verified_until,cancel_at_period_end,capacity,scheduled_product_id)
   values(p_restaurant,p_external,p_product,p_plan,p_cycle,p_active,p_ended,p_until,p_cancel,p_capacity,p_scheduled_product)
   on conflict(restaurant_id) do update set external_subscription_id=excluded.external_subscription_id,
    product_id=excluded.product_id,plan_code=excluded.plan_code,billing_cycle=excluded.billing_cycle,
    is_active=excluded.is_active,is_ended=excluded.is_ended,verified_until=excluded.verified_until,
    cancel_at_period_end=excluded.cancel_at_period_end,capacity=excluded.capacity,
    scheduled_product_id=excluded.scheduled_product_id,checked_at=now();
  return true;
 end if;

 if a.external_subscription_id is null or a.mode='test' then
  -- An expired historical restore must not replace a trial or become a first charge.
  if not p_active or p_ended or p_until<=now() then return false; end if;
  if a.mode='test' then
   insert into public.v2_apple_legacy_test_bindings(restaurant_id,payment_account)
    values(p_restaurant,to_jsonb(a)) on conflict(restaurant_id) do nothing;
   update public.v2_payment_accounts set mode='live', external_subscription_id=null, external_customer_id=null
    where restaurant_id=p_restaurant;
  end if;
 end if;
 perform public.v2_store_prepare_before_76(p_restaurant,r.owner_id,'apple','live',p_lease);
 applied := public.v2_store_apply_before_76(p_restaurant,p_lease,'apple','live',p_external,p_reference,
   p_product,p_plan,p_cycle,p_active,p_until,p_cancel,p_replace,p_ended);
 if applied is not true then return false; end if;
 perform public.v2_branch_apply_capacity(p_restaurant,p_lease,'apple',p_external,p_capacity);
 return true;
end $$;

revoke all on function public.v2_apple_prepare(uuid,uuid,uuid), public.v2_apple_open_intent(uuid,uuid,uuid,uuid), public.v2_apple_release_intent(uuid,uuid,uuid,uuid),
 public.v2_apple_apply(uuid,uuid,uuid,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean,integer,text),
 public.v2_store_prepare(uuid,uuid,text,text,uuid),
 public.v2_store_apply(uuid,uuid,text,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_prepare(uuid,uuid,uuid), public.v2_apple_open_intent(uuid,uuid,uuid,uuid), public.v2_apple_release_intent(uuid,uuid,uuid,uuid),
 public.v2_apple_apply(uuid,uuid,uuid,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean,integer,text),
 public.v2_store_prepare(uuid,uuid,text,text,uuid),
 public.v2_store_apply(uuid,uuid,text,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean)
 to service_role;
-- Pre-76 versions applied verified Apple sandbox receipts to their commercial
-- billing row. Project that *historical case only* back to its pre-existing
-- trial. Exempt, non-enforced, real and mixed-provider accounts stay on their
-- existing authority. NULL means all original computations should be used.
create or replace function public.v2_apple_legacy_trial(p_restaurant uuid,p_require_purchase boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(root.trial_ends_at>now(),false)
 from public.v2_restaurants selected
 join public.v2_restaurants root on root.id=coalesce(selected.billing_parent_id,selected.id)
 join public.v2_payment_accounts a on a.restaurant_id=root.id
 where selected.id=p_restaurant and a.provider='apple' and a.mode='test' and a.owner_id=root.owner_id
  and root.billing_enforcement_enabled and root.lemon_subscription_id is null and root.stripe_subscription_id is null
  and not public.v2_billing_exempt_single(root.id)
  and not exists(select 1 from public.v2_store_purchases live where live.restaurant_id=root.id
      and live.mode='live' and not live.is_ended and live.verified_until>now())
  and (not p_require_purchase or exists(select 1 from public.v2_store_purchases test
      where test.provider='apple' and test.mode='test' and test.external_id=a.external_subscription_id
        and test.restaurant_id=root.id));
$$;
revoke all on function public.v2_apple_legacy_trial(uuid,boolean) from public,anon,authenticated,service_role;

create or replace function public.v2_billing_source(p_restaurant uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 result:=public.v2_billing_source_before_76(p_restaurant);
 if result->>'provider'='apple' and result->>'mode'='test' and public.v2_apple_legacy_trial(p_restaurant,false) is not null then
  return result||jsonb_build_object('provider',null,'mode',null,'can_checkout',true);
 end if;
 return result;
end $$;

create or replace function public.v2_account_billing(p_restaurant uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; trial_open boolean;
begin
 result:=public.v2_account_billing_before_76(p_restaurant);
 -- The previous implementation must authorize the current member/owner first.
 if result is null or (result->>'id') is distinct from p_restaurant::text or (result->>'trial_exempt')::boolean is true then return result; end if;
 trial_open:=public.v2_apple_legacy_trial(p_restaurant,true);
 if trial_open is null then return result; end if;
 return result||jsonb_build_object('subscription_status','trialing','plan_code','advanced','billing_cycle','month',
  'billing_current_period_end',null,'grace_ends_at',null,'billing_cancel_at_period_end',false,
  'can_write',trial_open and coalesce((result->>'can_write')::boolean,false),
  'branch_capacity',least(coalesce((result->>'branch_capacity')::integer,1),1),
  'branch_can_read',trial_open and coalesce((result->>'branch_can_read')::boolean,false));
end $$;

-- Narrow legacy rights in the original database gates. New sandbox purchases
-- never write these fields. The original session, ownership and membership
-- checks remain in effect. Replacing the function bodies keeps policy OIDs.
do $$
declare base_name text; arg_name text; original regprocedure; body text;
begin
 foreach base_name in array array['v2_billing_can_write_single','v2_trial_access_allowed_single',
   'v2_plan_has_schedules','v2_plan_user_limit','v2_branch_capacity'] loop
  original:=to_regprocedure('public.'||base_name||'_before_76(uuid)');
  if original is null then continue; end if;
  select coalesce(proargnames[1],'p_restaurant') into arg_name from pg_proc where oid=original;
  if base_name='v2_branch_capacity' then
   body:='if allowed is not null and public.v2_apple_legacy_trial($1,true) is not null then return least(allowed,1); end if;';
  elsif base_name='v2_plan_user_limit' then
   body:='if allowed is not null and public.v2_apple_legacy_trial($1,true) is false then return 0; end if;';
  else
   body:='if allowed is true and public.v2_apple_legacy_trial($1,true) is false then return false; end if;';
  end if;
  body:=format('declare allowed %s; begin allowed:=public.%I($1); %s return allowed; end;',
    pg_get_function_result(original),base_name||'_before_76',body);
  execute format('create or replace function public.%I(%I uuid) returns %s language plpgsql stable security definer set search_path='''' as %L',
    base_name,arg_name,pg_get_function_result(original),body);
 end loop;
end $$;

-- If automated retention is installed, atomically exclude an Apple account
-- whose purchase might still be pending. Explicit owner-initiated deletion is
-- a different workflow and keeps its own checks.
do $$
begin
 if to_regprocedure('public.v2_retention_delete_before_76(uuid)') is not null then
  execute $wrapper$
   create or replace function public.v2_retention_delete(p_restaurant uuid) returns jsonb
   language plpgsql security definer set search_path='' as $body$
   begin
    perform 1 from public.v2_restaurants where id=p_restaurant for update;
    if exists(select 1 from public.v2_apple_checkout_intents where restaurant_id=p_restaurant
       and released_at is null and expires_at>now()) then
     return jsonb_build_object('deleted',false,'reason','store_purchase_unresolved');
    end if;
    return public.v2_retention_delete_before_76(p_restaurant);
   end $body$;
  $wrapper$;
 end if;
end $$;

notify pgrst,'reload schema';
$unomesa_script_76$;
    IF to_regprocedure('public.v2_apple_prepare(uuid,uuid,uuid)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 76';
    END IF;
  END IF;
END
$unomesa_install_76$;

-- 77_FIN_PRUEBA_TRAS_COMPRA_MOVIL.sql
DO $unomesa_install_77$
BEGIN
  IF to_regprocedure('public.v2_billing_can_write_single_before_77(uuid)') IS NULL THEN
    EXECUTE $unomesa_script_77$
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
declare
 previous regprocedure := to_regprocedure('public.v2_billing_can_write_single(uuid)');
begin
 if previous is null or to_regprocedure('public.v2_billing_can_write_single_before_76(uuid)') is null then
  raise exception 'Aplica primero la migración 76 de facturación.';
 end if;
 if to_regprocedure('public.v2_billing_can_write_single_before_77(uuid)') is null then
  execute replace(pg_get_functiondef(previous),
    'CREATE OR REPLACE FUNCTION public.v2_billing_can_write_single(',
    'CREATE OR REPLACE FUNCTION public.v2_billing_can_write_single_before_77(');
 end if;
end $$;
revoke all on function public.v2_billing_can_write_single_before_77(uuid)
 from public, anon, authenticated, service_role;

create or replace function public.v2_billing_can_write_single(p_restaurant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
 allowed boolean := public.v2_billing_can_write_single_before_77(p_restaurant);
begin
 -- Preserve existing denials, including suspension, MFA and the legacy Apple sandbox rules.
 if allowed is not true then return allowed; end if;
 return not exists (
  select 1 from public.v2_restaurants r
  join public.v2_payment_accounts a on a.restaurant_id=r.id
  join public.v2_store_purchases p on p.restaurant_id=r.id and p.provider=a.provider
      and p.mode=a.mode and p.external_id=a.external_subscription_id
  where r.id=p_restaurant and r.billing_enforcement_enabled is true
    and r.trial_ends_at>now() and r.billing_current_period_end is not null
    and a.mode='live' and a.provider in ('apple','google_play')
    and public.v2_billing_exempt_single(r.id) is false
    and ((r.subscription_status='active' and r.billing_current_period_end>now())
      or (r.subscription_status='past_due' and r.grace_ends_at>now())) is not true
 );
end $$;
-- Only the existing authorized billing functions may call the private implementation.
revoke all on function public.v2_billing_can_write_single(uuid) from public, anon, authenticated;
$unomesa_script_77$;
    IF to_regprocedure('public.v2_billing_can_write_single_before_77(uuid)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 77';
    END IF;
  END IF;
END
$unomesa_install_77$;

-- 78_CAMBIO_DE_PLATAFORMA_AL_VENCER.sql
DO $unomesa_install_78$
BEGIN
  IF to_regprocedure('public.v2_billing_arm_handoff(uuid,uuid,uuid,text,timestamptz,uuid)') IS NULL THEN
    EXECUTE $unomesa_script_78$
set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $$
declare fn text; original regprocedure;
begin
 if to_regprocedure('public.v2_billing_can_write_single_before_77(uuid)') is null then
  raise exception 'Se requiere la migración 77.';
 end if;
 foreach fn in array array['v2_billing_source','v2_billing_can_write_single'] loop
  original:=to_regprocedure('public.'||fn||'(uuid)');
  if original is null then raise exception 'Falta la función %',fn; end if;
  if to_regprocedure('public.'||fn||'_before_78(uuid)') is null then
   execute replace(pg_get_functiondef(original),'CREATE OR REPLACE FUNCTION public.'||fn||'(',
     'CREATE OR REPLACE FUNCTION public.'||fn||'_before_78(');
  end if;
  execute format('revoke all on function public.%I(uuid) from public,anon,authenticated,service_role',fn||'_before_78');
 end loop;
end $$;

alter table public.v2_payment_accounts add column if not exists switch_started_at timestamptz;
alter table public.v2_payment_accounts add column if not exists switch_released_at timestamptz;
alter table public.v2_payment_accounts add column if not exists switch_attempt uuid;
alter table public.v2_payment_accounts add column if not exists switch_attempt_opened_at timestamptz;
alter table public.v2_payment_accounts add column if not exists switch_armed_at timestamptz;
alter table public.v2_payment_accounts add column if not exists switch_pending_at timestamptz;

create table if not exists public.v2_mobile_handoff_attempts (
 attempt uuid primary key,
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, provider text not null, epoch timestamptz not null,
 opened_at timestamptz not null default clock_timestamp(), armed_at timestamptz, pending_at timestamptz, resolved_at timestamptz
);
create index if not exists v2_mobile_handoff_unresolved_idx on public.v2_mobile_handoff_attempts(restaurant_id,epoch)
 where armed_at is not null and resolved_at is null;
alter table public.v2_mobile_handoff_attempts enable row level security;
revoke all on public.v2_mobile_handoff_attempts from public,anon,authenticated,service_role;

create table if not exists public.v2_billing_source_history (
 id bigint generated always as identity primary key,
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null,
 provider text not null, mode text not null, external_subscription_id text,
 retired_at timestamptz not null,
 account_snapshot jsonb not null, lemon_identifiers jsonb not null
);
create index if not exists v2_source_history_latest_idx on public.v2_billing_source_history(restaurant_id,provider,mode,retired_at desc);
create index if not exists v2_source_history_reference_idx on public.v2_billing_source_history(provider,mode,external_subscription_id)
 where external_subscription_id is not null;

create table if not exists public.v2_lemon_terminal_sources (
 restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
 mode text not null, external_subscription_id text not null, terminal boolean not null
);
alter table public.v2_billing_source_history enable row level security;
alter table public.v2_lemon_terminal_sources enable row level security;
revoke all on public.v2_billing_source_history, public.v2_lemon_terminal_sources from public,anon,authenticated,service_role;
grant select on public.v2_billing_source_history to service_role;

-- A local "cancelled" can also mean a payment hold. Record the outcome of a
-- fresh Lemon API verification of the exact source while holding its billing lease.
create or replace function public.v2_billing_mark_lemon_terminal(
 p_restaurant uuid,p_lease uuid,p_mode text,p_external text,p_terminal boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts;
begin
 select * into strict r from public.v2_restaurants where id=p_restaurant for update;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into strict a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if p_external is null or p_terminal is null or a.provider is distinct from 'lemon_squeezy' or a.owner_id is distinct from r.owner_id
  or a.mode is distinct from p_mode or a.external_subscription_id is distinct from p_external
  or r.lemon_subscription_id is distinct from p_external or a.external_customer_id is null
  or r.lemon_customer_id is distinct from a.external_customer_id
  or (p_terminal and (r.subscription_status is distinct from 'cancelled' or coalesce(r.billing_current_period_end>now(),false)
   or coalesce(r.grace_ends_at>now(),false))) then raise exception 'BILLING_SOURCE_CHANGED'; end if;
 insert into public.v2_lemon_terminal_sources(restaurant_id,mode,external_subscription_id,terminal)
 values(p_restaurant,p_mode,p_external,p_terminal) on conflict(restaurant_id) do update
 set mode=excluded.mode,external_subscription_id=excluded.external_subscription_id,terminal=excluded.terminal;
 return true;
end $$;

-- Called only with the locked canonical source (or inside the authorized read projection).
create or replace function public.v2_billing_source_releasable(r public.v2_restaurants,a public.v2_payment_accounts)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if (a.mode='live' or (a.provider='google_play' and a.mode='test' and a.external_subscription_id is not null)) is not true
  or a.provider is null or a.owner_id is null or a.restaurant_id is distinct from r.id or a.restaurant_id is null or a.owner_id is distinct from r.owner_id
  or r.billing_parent_id is not null or r.stripe_subscription_id is not null or r.access_status in ('suspended','deleted')
  or public.v2_billing_exempt(r.id) is not false or a.provider not in ('apple','google_play','lemon_squeezy') then return false; end if;
 if exists(select 1 from public.v2_billing_state s where s.restaurant_id=r.id and s.pending_plan_change is not null)
  or exists(select 1 from public.v2_apple_checkout_intents i where i.restaurant_id=r.id and i.released_at is null and i.expires_at>now()
    and not exists(select 1 from public.v2_mobile_handoff_attempts t where t.attempt=i.attempt and t.restaurant_id=r.id
      and t.owner_id=r.owner_id and t.epoch=a.switch_started_at and (t.armed_at is null or t.resolved_at is not null)))
  or exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=r.id and c.subscription_id is null and c.expires_at>now()) then return false; end if;
 if a.external_subscription_id is null then
  -- A Google payment can remain pending well beyond a web checkout timeout.
  if a.switch_started_at is null then return false; end if;
  if a.provider='lemon_squeezy' then
    return a.switch_released_at is not null or a.switch_started_at+interval '15 minutes'<=now();
  end if;
  return a.switch_attempt is not null and not exists(select 1 from public.v2_mobile_handoff_attempts t
   where t.restaurant_id=r.id and t.epoch=a.switch_started_at and t.armed_at is not null and t.resolved_at is null);
 end if;
 if r.subscription_status is distinct from 'cancelled' or coalesce(r.billing_current_period_end>now(),false)
  or coalesce(r.grace_ends_at>now(),false) then return false; end if;
 if a.provider='lemon_squeezy' then
  return r.lemon_subscription_id is not distinct from a.external_subscription_id and a.external_customer_id is not null
    and r.lemon_customer_id is not distinct from a.external_customer_id and exists(
     select 1 from public.v2_lemon_terminal_sources t where t.restaurant_id=r.id and t.mode=a.mode
      and t.external_subscription_id=a.external_subscription_id and t.terminal);
 end if;
 return r.lemon_subscription_id is null and exists(select 1 from public.v2_store_purchases p
   where p.restaurant_id=r.id and p.provider=a.provider and p.mode=a.mode and p.external_id=a.external_subscription_id
     and p.is_ended is true and p.verified_until<=now());
end $$;

create or replace function public.v2_billing_switch_checkout(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_old_provider text,p_old_mode text,p_old_external text,p_provider text,p_mode text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts; instant timestamptz;
begin
 if p_provider is null or p_provider not in ('apple','google_play','lemon_squeezy') or p_mode is distinct from 'live' then
   raise exception 'BILLING_SWITCH_TARGET'; end if;
 select * into strict r from public.v2_restaurants where id=p_restaurant for update;
 if p_owner is null or r.owner_id is distinct from p_owner then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into strict a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if a.provider is distinct from p_old_provider or a.mode is distinct from p_old_mode or a.external_subscription_id is distinct from p_old_external then
  raise exception 'BILLING_SOURCE_CHANGED'; end if;
 if p_provider=p_old_provider and p_mode=p_old_mode and p_old_external is not null then raise exception 'USE_EXISTING_PROVIDER'; end if;
 if public.v2_billing_source_releasable(r,a) is not true then raise exception 'BILLING_SOURCE_NOT_ENDED'; end if;
 if a.provider='apple' and a.external_subscription_id is null and a.switch_attempt is not null then
  perform public.v2_apple_release_intent(r.id,p_owner,p_lease,a.switch_attempt);
 end if;
 instant:=clock_timestamp();
 insert into public.v2_billing_source_history(restaurant_id,owner_id,provider,mode,external_subscription_id,retired_at,account_snapshot,lemon_identifiers)
 values(r.id,r.owner_id,a.provider,a.mode,a.external_subscription_id,instant,to_jsonb(a),
   jsonb_build_object('subscription_id',r.lemon_subscription_id,'customer_id',r.lemon_customer_id));
 if a.provider='lemon_squeezy' then
  update public.v2_restaurants set lemon_subscription_id=null,lemon_customer_id=null where id=r.id;
 end if;
 update public.v2_payment_accounts set provider=p_provider,mode=p_mode,external_subscription_id=null,external_customer_id=null,
   switch_started_at=instant,switch_released_at=null,switch_attempt=null,switch_attempt_opened_at=null,switch_armed_at=null,switch_pending_at=null where restaurant_id=r.id;
 return true;
end $$;

create or replace function public.v2_billing_switch_mobile(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_old_provider text,p_old_mode text,p_old_external text,p_provider text,p_mode text,p_attempt uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare token uuid; started timestamptz; opened timestamptz; a public.v2_payment_accounts; resume boolean:=false;
begin
 if p_attempt is null or p_provider is null or p_provider not in ('apple','google_play') or p_mode is distinct from 'live' then raise exception 'BILLING_SWITCH_TARGET'; end if;
 perform 1 from public.v2_restaurants r where r.id=p_restaurant and r.owner_id=p_owner and r.billing_parent_id is null
   and r.access_status not in ('suspended','deleted') and public.v2_billing_exempt(r.id) is false for update;
 if not found then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into strict a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if a.provider=p_provider and a.provider=p_old_provider and a.mode=p_mode and a.mode=p_old_mode and p_old_external is null
   and a.external_subscription_id is null and a.owner_id=p_owner and a.switch_started_at is not null and a.switch_attempt is not null then
  if a.switch_pending_at is not null then raise exception 'BILLING_PAYMENT_PENDING'; end if;
  resume:=exists(select 1 from public.v2_mobile_handoff_attempts t where t.restaurant_id=p_restaurant and t.epoch=a.switch_started_at
     and t.armed_at is not null and t.resolved_at is null);
 end if;
 if not resume then
  perform public.v2_billing_switch_checkout(p_restaurant,p_owner,p_lease,p_old_provider,p_old_mode,p_old_external,p_provider,p_mode);
 end if;
 opened:=clock_timestamp();
 update public.v2_payment_accounts set switch_attempt=p_attempt,switch_attempt_opened_at=opened,switch_armed_at=null,switch_released_at=null
  where restaurant_id=p_restaurant returning switch_started_at into strict started;
 insert into public.v2_mobile_handoff_attempts(attempt,restaurant_id,owner_id,provider,epoch,opened_at)
 values(p_attempt,p_restaurant,p_owner,p_provider,started,opened);
 if p_provider='apple' then
  token:=public.v2_apple_open_intent(p_restaurant,p_owner,p_lease,p_attempt);
 else
  token:=public.v2_store_prepare(p_restaurant,p_owner,p_provider,p_mode,p_lease);
 end if;
 if token is null then raise exception 'STORE_PREPARE'; end if;
 return jsonb_build_object('accountToken',token,'switchStartedAt',started,'resumed',resume);
end $$;

-- Preparing a sheet cannot charge a card. Only an exact, still-current attempt
-- can be armed by its owner immediately before calling the native store.
create or replace function public.v2_billing_change_handoff_attempt(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_provider text,p_started_at timestamptz,p_attempt uuid,p_action text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.v2_payment_accounts; t public.v2_mobile_handoff_attempts; stamp timestamptz:=clock_timestamp(); still_pending timestamptz;
begin
 perform 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner for update;
 if not found then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into a from public.v2_payment_accounts where restaurant_id=p_restaurant and owner_id=p_owner
  and provider=p_provider and mode='live' and switch_started_at=p_started_at and external_subscription_id is null for update;
 if not found then return false; end if;
 select * into t from public.v2_mobile_handoff_attempts where attempt=p_attempt and restaurant_id=p_restaurant
  and owner_id=p_owner and provider=p_provider and epoch=p_started_at for update;
 if not found or t.resolved_at is not null then return false; end if;
 if p_action='arm' then
  if a.switch_attempt is distinct from t.attempt or a.switch_pending_at is not null then return false; end if;
  -- Only one store invocation per attempt. A lost response resumes with a new nonce.
  if t.armed_at is not null then return false; end if;
  update public.v2_mobile_handoff_attempts set armed_at=stamp where attempt=t.attempt;
  update public.v2_payment_accounts set switch_armed_at=stamp where restaurant_id=p_restaurant;
 elsif p_action='pending' then
  if t.armed_at is null and t.attempt is distinct from a.switch_attempt then return false; end if;
  update public.v2_mobile_handoff_attempts set armed_at=coalesce(armed_at,stamp),pending_at=coalesce(pending_at,stamp) where attempt=t.attempt;
  update public.v2_payment_accounts set switch_pending_at=coalesce(switch_pending_at,stamp) where restaurant_id=p_restaurant;
 elsif p_action in ('release','resolve') then
  if t.pending_at is not null and p_action='release' then return false; end if;
  update public.v2_mobile_handoff_attempts set resolved_at=stamp where attempt=t.attempt;
  if p_provider='apple' then perform public.v2_apple_release_intent(p_restaurant,p_owner,p_lease,p_attempt); end if;
  select min(pending_at) into still_pending from public.v2_mobile_handoff_attempts
    where restaurant_id=p_restaurant and epoch=p_started_at and armed_at is not null and resolved_at is null;
  update public.v2_payment_accounts set switch_pending_at=still_pending,
    switch_released_at=case when switch_attempt=t.attempt then stamp else switch_released_at end where restaurant_id=p_restaurant;
 else raise exception 'BILLING_HANDOFF_ACTION'; end if;
 return true;
end $$;

do $$
declare name text; action text;
begin
 foreach action in array array['arm','pending','release','resolve'] loop
  name:=case when action='pending' then 'v2_billing_mark_handoff_pending' else 'v2_billing_'||action||'_handoff' end;
  execute format('create or replace function public.%I(p_restaurant uuid,p_owner uuid,p_lease uuid,p_provider text,p_started_at timestamptz,p_attempt uuid)
   returns boolean language sql security definer set search_path='''' as %L',name,
   format('select public.v2_billing_change_handoff_attempt($1,$2,$3,$4,$5,$6,%L)',action));
  execute format('revoke all on function public.%I(uuid,uuid,uuid,text,timestamptz,uuid) from public,anon,authenticated,service_role',name);
  execute format('grant execute on function public.%I(uuid,uuid,uuid,text,timestamptz,uuid) to service_role',name);
 end loop;
end $$;

-- An in-flight request from a pre-upgrade worker cannot claim a retired
-- original at the start of a later checkout. The verifier signs off on the
-- exact new paid period, under the same short-lived database lease as apply.
create table if not exists public.v2_mobile_handoff_proofs (
 restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
 provider text not null, mode text not null, external_id text not null,
 lease uuid not null, epoch timestamptz not null, purchase_at timestamptz not null
);
alter table public.v2_mobile_handoff_proofs enable row level security;
revoke all on public.v2_mobile_handoff_proofs from public,anon,authenticated,service_role;

create or replace function public.v2_billing_authorize_handoff_receipt(
 p_restaurant uuid,p_lease uuid,p_provider text,p_mode text,p_external text,p_started_at timestamptz,p_purchase_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts;
begin
 select * into strict r from public.v2_restaurants where id=p_restaurant for update;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into strict a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if p_external is null or p_external='' or p_mode is distinct from 'live' or p_provider is null or p_provider not in ('apple','google_play')
  or p_started_at is null or p_purchase_at is null or not isfinite(p_purchase_at) or p_purchase_at<date_trunc('milliseconds',p_started_at)
  or a.provider is distinct from p_provider or a.mode is distinct from p_mode or a.owner_id is distinct from r.owner_id
  or a.switch_started_at is distinct from p_started_at or a.external_subscription_id is not null then raise exception 'BILLING_SOURCE_CHANGED'; end if;
 insert into public.v2_mobile_handoff_proofs(restaurant_id,provider,mode,external_id,lease,epoch,purchase_at)
 values(r.id,p_provider,p_mode,p_external,p_lease,p_started_at,p_purchase_at)
 on conflict(restaurant_id) do update set provider=excluded.provider,mode=excluded.mode,external_id=excluded.external_id,
 lease=excluded.lease,epoch=excluded.epoch,purchase_at=excluded.purchase_at;
 return true;
end $$;

create or replace function public.v2_guard_mobile_handoff_receipt()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.switch_started_at is not null and old.external_subscription_id is null and new.external_subscription_id is not null
  and new.provider in ('apple','google_play') and new.mode='live' and not exists(
    select 1 from public.v2_mobile_handoff_proofs p join public.v2_billing_state b on b.restaurant_id=p.restaurant_id and b.lease_token=p.lease
    where p.restaurant_id=new.restaurant_id and p.provider=new.provider and p.mode=new.mode and p.external_id=new.external_subscription_id
      and p.epoch=old.switch_started_at and b.lease_until>clock_timestamp()) then raise exception 'BILLING_HANDOFF_PROOF'; end if;
 return new;
end $$;
create or replace trigger v2_guard_mobile_handoff_receipt before update of external_subscription_id
 on public.v2_payment_accounts for each row execute function public.v2_guard_mobile_handoff_receipt();

-- Historical Lemon IDs are terminal. Even an old webhook delivered after a
-- later switch back to Lemon cannot write the old binding into a new checkout.
create or replace function public.v2_guard_retired_lemon_source()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.provider='lemon_squeezy' and new.external_subscription_id is not null and exists (
    select 1 from public.v2_billing_source_history h where h.provider=new.provider and h.mode=new.mode
    and h.external_subscription_id=new.external_subscription_id) then raise exception 'BILLING_SOURCE_RETIRED'; end if;
 return new;
end $$;
create or replace trigger v2_guard_retired_lemon_source before insert or update of provider,mode,external_subscription_id
 on public.v2_payment_accounts for each row execute function public.v2_guard_retired_lemon_source();

-- Guard both historical IDs and hosted links predating a retirement. Some
-- pre-upgrade subscription callbacks already have an attempt and need no
-- change to the pointer, so the check must precede the entire Lemon write.
create or replace function public.v2_guard_lemon_attempt_epoch(p_attempt uuid,p_lease uuid,p_external text)
returns void language plpgsql security definer set search_path='' as $$
declare rid uuid; opened timestamptz;
begin
 select restaurant_id,created_at into rid,opened from public.v2_lemon_checkouts where id=p_attempt;
 if rid is not null then
  perform 1 from public.v2_restaurants where id=rid for update;
  if exists(select 1 from public.v2_billing_source_history h where h.restaurant_id=rid and h.provider='lemon_squeezy'
      and (h.external_subscription_id=p_external or opened is null or h.retired_at>=opened)) then raise exception 'BILLING_SOURCE_RETIRED'; end if;
 end if;
end $$;

do $$
declare sig constant text:='(text,timestamptz,uuid,uuid,text,text,text,text,text,text,timestamptz,boolean,timestamptz)';
 original regprocedure:=to_regprocedure('public.v2_lemon_apply'||sig);
 definition text; body text; invoke text;
begin
 if original is not null and to_regprocedure('public.v2_lemon_apply_before_78'||sig) is null then
  select prosrc into strict body from pg_proc where oid=original and not proretset and prolang=(select oid from pg_language where lanname='plpgsql');
  definition:=pg_get_functiondef(original);
  execute replace(definition,'CREATE OR REPLACE FUNCTION public.v2_lemon_apply(','CREATE OR REPLACE FUNCTION public.v2_lemon_apply_before_78(');
  execute 'revoke all on function public.v2_lemon_apply_before_78'||sig||' from public,anon,authenticated,service_role';
  invoke:='public.v2_lemon_apply_before_78($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)';
  invoke:=case when pg_get_function_result(original)='void' then 'perform '||invoke||'; return;'
          else 'return '||invoke||';' end;
  if position(body in definition)=0 then raise exception 'LEMON_FUNCTION_DEFINITION'; end if;
  execute replace(definition,body,'begin perform public.v2_guard_lemon_attempt_epoch($3,$4,$8); '||invoke||' end');
 end if;
end $$;

create or replace function public.v2_billing_source(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb; account jsonb; root uuid; a public.v2_payment_accounts; r public.v2_restaurants; previous_provider text; available boolean;
begin
 data:=public.v2_billing_source_before_78(p_restaurant);
 account:=public.v2_account_billing(p_restaurant);
 if data is null or account->>'id' is distinct from p_restaurant::text or (account->>'is_owner')::boolean is not true then return data; end if;
 root:=coalesce((account->>'billing_root_id')::uuid,p_restaurant);
 select * into r from public.v2_restaurants where id=root;
 select * into a from public.v2_payment_accounts where restaurant_id=root;
 -- Preserve 76's deliberately hidden Apple sandbox source.
 if a.restaurant_id is null or data->>'provider' is null then return data; end if;
 available:=public.v2_billing_source_releasable(r,a);
 if a.switch_started_at is not null then
  select h.provider into previous_provider from public.v2_billing_source_history h where h.restaurant_id=root
    and h.external_subscription_id is not null order by h.retired_at desc,h.id desc limit 1;
 end if;
 return data||jsonb_build_object('has_subscription',a.external_subscription_id is not null,
  'previous_provider',previous_provider,'checkout_pending',a.switch_started_at is not null and a.external_subscription_id is null and not available,
  'payment_pending',a.external_subscription_id is null and a.switch_pending_at is not null,
  'resume_checkout',a.external_subscription_id is null and a.switch_attempt is not null and a.switch_pending_at is null and not available,
  'can_switch_provider',available);
end $$;

-- Retiring the old pointer must not resurrect unspent days of the original trial.
create or replace function public.v2_billing_can_write_single(p_restaurant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare allowed boolean:=public.v2_billing_can_write_single_before_78(p_restaurant);
begin
 if allowed is not true then return allowed; end if;
 return not exists(select 1 from public.v2_restaurants r join public.v2_payment_accounts a on a.restaurant_id=r.id
  where r.id=p_restaurant and a.switch_started_at is not null and r.billing_enforcement_enabled
   and public.v2_billing_exempt_single(r.id) is false and r.trial_ends_at>now()
   and exists(select 1 from public.v2_billing_source_history h where h.restaurant_id=r.id and h.mode='live' and h.external_subscription_id is not null)
   and ((r.subscription_status='active' and r.billing_current_period_end>now()) or
    (r.subscription_status='past_due' and r.grace_ends_at>now())) is not true);
end $$;

revoke all on function public.v2_billing_source_releasable(public.v2_restaurants,public.v2_payment_accounts),
 public.v2_guard_retired_lemon_source(),public.v2_guard_lemon_attempt_epoch(uuid,uuid,text),public.v2_guard_mobile_handoff_receipt(),
 public.v2_billing_authorize_handoff_receipt(uuid,uuid,text,text,text,timestamptz,timestamptz),public.v2_billing_can_write_single(uuid),
 public.v2_billing_mark_lemon_terminal(uuid,uuid,text,text,boolean),public.v2_billing_change_handoff_attempt(uuid,uuid,uuid,text,timestamptz,uuid,text),
 public.v2_billing_switch_checkout(uuid,uuid,uuid,text,text,text,text,text),
 public.v2_billing_switch_mobile(uuid,uuid,uuid,text,text,text,text,text,uuid) from public,anon,authenticated;
revoke all on function public.v2_billing_source(uuid) from public,anon;
grant execute on function public.v2_billing_source(uuid) to authenticated,service_role;
grant execute on function public.v2_billing_authorize_handoff_receipt(uuid,uuid,text,text,text,timestamptz,timestamptz),
 public.v2_billing_mark_lemon_terminal(uuid,uuid,text,text,boolean),
 public.v2_billing_switch_checkout(uuid,uuid,uuid,text,text,text,text,text),
 public.v2_billing_switch_mobile(uuid,uuid,uuid,text,text,text,text,text,uuid) to service_role;
notify pgrst,'reload schema';
$unomesa_script_78$;
    IF to_regprocedure('public.v2_billing_arm_handoff(uuid,uuid,uuid,text,timestamptz,uuid)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 78';
    END IF;
  END IF;
END
$unomesa_install_78$;

-- 79_PRIMER_INTENTO_GOOGLE_PLAY.sql
DO $unomesa_install_79$
BEGIN
  IF to_regprocedure('public.v2_billing_first_google_attempt(uuid,uuid,uuid,uuid)') IS NULL THEN
    EXECUTE $unomesa_script_79$
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
 if to_regprocedure('public.v2_billing_arm_handoff(uuid,uuid,uuid,text,timestamptz,uuid)') is null then
  raise exception 'Se requiere la migración 78';
 end if;
end $$;

create or replace function public.v2_billing_first_google_attempt(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare token uuid; opened timestamptz;
begin
 if p_attempt is null then raise exception 'BILLING_HANDOFF_ATTEMPT'; end if;
 perform 1 from public.v2_restaurants r where r.id=p_restaurant and r.owner_id=p_owner
  and r.billing_parent_id is null and r.access_status not in ('suspended','deleted')
  and r.lemon_subscription_id is null and r.stripe_subscription_id is null
  and public.v2_billing_exempt(r.id) is false for update;
 if not found then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state b where b.restaurant_id=p_restaurant and b.lease_token=p_lease
  and b.lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 -- Never reclassify a previous checkout, including an old Play binding with an unknown outcome.
 if exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=p_restaurant)
  or exists(select 1 from public.v2_store_purchases p where p.restaurant_id=p_restaurant and p.mode='live')
  or exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant
   and c.subscription_id is null and c.expires_at>now()) then raise exception 'BILLING_SOURCE_CHANGED'; end if;

 token:=public.v2_store_prepare(p_restaurant,p_owner,'google_play','live',p_lease);
 if token is null then raise exception 'STORE_PREPARE'; end if;
 opened:=clock_timestamp();
 update public.v2_payment_accounts set switch_started_at=opened,switch_attempt=p_attempt,switch_attempt_opened_at=opened
  where restaurant_id=p_restaurant and owner_id=p_owner and provider='google_play' and mode='live'
   and external_subscription_id is null and switch_started_at is null;
 if not found then raise exception 'BILLING_SOURCE_CHANGED'; end if;
 insert into public.v2_mobile_handoff_attempts(attempt,restaurant_id,owner_id,provider,epoch,opened_at)
  values(p_attempt,p_restaurant,p_owner,'google_play',opened,opened);
 return jsonb_build_object('accountToken',token,'switchStartedAt',opened);
end $$;

revoke all on function public.v2_billing_first_google_attempt(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.v2_billing_first_google_attempt(uuid,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
$unomesa_script_79$;
    IF to_regprocedure('public.v2_billing_first_google_attempt(uuid,uuid,uuid,uuid)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 79';
    END IF;
  END IF;
END
$unomesa_install_79$;

-- 80_RECUPERAR_INTENTO_APPLE.sql
DO $unomesa_install_80$
BEGIN
  IF to_regprocedure('public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text)') IS NULL THEN
    EXECUTE $unomesa_script_80$
set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $$
begin
 if to_regprocedure('public.v2_billing_source_releasable(public.v2_restaurants,public.v2_payment_accounts)') is null then
  raise exception 'Se requiere la migración 78.';
 end if;
end $$;

create table if not exists public.v2_apple_checkout_abandonments (
 challenge uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, epoch timestamptz not null, checkout_snapshot jsonb not null,
 requested_at timestamptz not null, completed_at timestamptz, evidence text,
 check ((completed_at is null and evidence is null) or
   (completed_at is not null and evidence is not null and evidence in ('store_restore','owner_checked_history')))
);
create unique index if not exists v2_apple_checkout_abandonments_open
 on public.v2_apple_checkout_abandonments(restaurant_id) where completed_at is null;
alter table public.v2_apple_checkout_abandonments enable row level security;
revoke all on public.v2_apple_checkout_abandonments from public,anon,authenticated,service_role;

create or replace function public.v2_apple_abandon_checkout(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_challenge uuid default null,p_evidence text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r public.v2_restaurants;
 a public.v2_payment_accounts;
 request public.v2_apple_checkout_abandonments;
 frozen jsonb;
 attempts jsonb;
 token uuid;
 stamp timestamptz;
begin
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if not found or p_owner is null or r.owner_id is distinct from p_owner or r.billing_parent_id is not null or
   r.access_status in ('suspended','deleted') or public.v2_billing_exempt(r.id) is not false then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=r.id and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 if p_challenge is not null then
  if p_evidence is null or p_evidence not in ('store_restore','owner_checked_history') then raise exception 'BILLING_RECOVERY_CONFIRM'; end if;
  select * into request from public.v2_apple_checkout_abandonments
    where restaurant_id=r.id and owner_id=p_owner and challenge=p_challenge for update;
  if not found then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
  -- Replaying a completed confirmation returns its result without touching a later purchase.
  if request.completed_at is not null then return jsonb_build_object('released',true); end if;
  if request.requested_at+interval '10 minutes'<=clock_timestamp() then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 elsif p_evidence is not null then raise exception 'BILLING_RECOVERY_CONFIRM';
 end if;

 select * into a from public.v2_payment_accounts where restaurant_id=r.id for update;
 if not found or a.owner_id is distinct from p_owner or a.provider is distinct from 'apple' or a.mode is distinct from 'live'
   or a.external_subscription_id is not null or a.switch_started_at is null or a.switch_attempt is null
   or r.stripe_subscription_id is not null or r.lemon_subscription_id is not null or r.subscription_status is distinct from 'cancelled'
   or r.billing_current_period_end>now() or r.grace_ends_at>now()
   or not exists(select 1 from public.v2_billing_source_history h where h.restaurant_id=r.id and h.owner_id=p_owner
     and h.external_subscription_id is not null and h.retired_at<=a.switch_started_at)
  then raise exception 'BILLING_RECOVERY_CHANGED'; end if;

 -- A supplied identity, device report or owner statement can never override recorded payment evidence.
 if a.switch_pending_at is not null
   or exists(select 1 from public.v2_mobile_handoff_attempts t where t.restaurant_id=r.id and t.epoch=a.switch_started_at
       and t.resolved_at is null and (t.armed_at is not null or t.attempt=a.switch_attempt)
       and (t.pending_at is not null or t.provider<>'apple' or t.owner_id<>p_owner))
   or exists(select 1 from public.v2_billing_state s where s.restaurant_id=r.id and s.pending_plan_change is not null)
   or exists(select 1 from public.v2_store_purchases p where p.restaurant_id=r.id and p.mode='live'
       and (p.is_ended is not true or p.verified_until>now()))
   or exists(select 1 from public.v2_mobile_handoff_proofs p where p.restaurant_id=r.id and p.epoch=a.switch_started_at)
   or exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=r.id and c.subscription_id is null and c.expires_at>now())
   or exists(select 1 from public.v2_apple_checkout_intents i where i.restaurant_id=r.id and i.released_at is null and i.expires_at>now()
       and (i.owner_id<>p_owner or i.attempt<>a.switch_attempt))
  then raise exception 'BILLING_RECOVERY_PENDING'; end if;

 if exists(select 1 from public.v2_apple_sandbox_accounts s where s.restaurant_id=r.id
       and (s.is_ended is not true or s.verified_until>now())) then raise exception 'BILLING_RECOVERY_SANDBOX'; end if;
 select account_token into token from public.v2_store_identity where restaurant_id=r.id;
 if token is null or not exists(select 1 from public.v2_mobile_handoff_attempts t where t.restaurant_id=r.id
      and t.epoch=a.switch_started_at and t.provider='apple' and t.owner_id=p_owner and t.armed_at is not null and t.resolved_at is null)
  then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 -- Only armed attempts and the current prepared nonce can still reach a store (SQL 78).
 -- These predicates match the partial armed-attempt index and the attempt primary key.
 select jsonb_agg(to_jsonb(t) order by t.attempt) into attempts from public.v2_mobile_handoff_attempts t
   where t.restaurant_id=r.id and t.epoch=a.switch_started_at and t.resolved_at is null
     and (t.armed_at is not null or t.attempt=a.switch_attempt);
 frozen:=jsonb_build_object('accountToken',token,'epoch',a.switch_started_at,'latest',a.switch_attempt,'attempts',attempts);
 stamp:=clock_timestamp();
 if p_challenge is null then
  -- Replace an unused challenge, but preserve completed confirmations and their exact attempt snapshots.
  insert into public.v2_apple_checkout_abandonments as c(restaurant_id,owner_id,epoch,checkout_snapshot,requested_at)
  values(r.id,p_owner,a.switch_started_at,frozen,stamp)
  on conflict(restaurant_id) where completed_at is null do update
    set challenge=excluded.challenge,owner_id=excluded.owner_id,epoch=excluded.epoch,
      checkout_snapshot=excluded.checkout_snapshot,requested_at=excluded.requested_at
  returning * into request;
  return jsonb_build_object('challenge',request.challenge,'accountToken',token);
 end if;
 if request.epoch is distinct from a.switch_started_at or request.checkout_snapshot is distinct from frozen
  then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 update public.v2_mobile_handoff_attempts set resolved_at=stamp where restaurant_id=r.id and epoch=a.switch_started_at
   and owner_id=p_owner and provider='apple' and resolved_at is null and (armed_at is not null or attempt=a.switch_attempt);
 perform public.v2_apple_release_intent(r.id,p_owner,p_lease,a.switch_attempt);
 update public.v2_payment_accounts set switch_released_at=stamp where restaurant_id=r.id;
 -- Re-use the same commercial guard that every subsequent change of provider must pass.
 if public.v2_billing_source_releasable(r,(select pa from public.v2_payment_accounts pa where restaurant_id=r.id)) is not true
  then raise exception 'BILLING_RECOVERY_PENDING'; end if;
 update public.v2_apple_checkout_abandonments set completed_at=stamp,evidence=p_evidence where challenge=p_challenge;
 return jsonb_build_object('released',true);
end $$;
revoke all on function public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
$unomesa_script_80$;
    IF to_regprocedure('public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 80';
    END IF;
  END IF;
END
$unomesa_install_80$;

-- 81_PAGO_PENDIENTE_GOOGLE_PLAY.sql
DO $unomesa_install_81$
BEGIN
  IF to_regprocedure('public.v2_google_bind_pending_reference(uuid,uuid,uuid,timestamptz,uuid,uuid,text)') IS NULL THEN
    EXECUTE $unomesa_script_81$
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$ begin
 if to_regprocedure('public.v2_billing_first_google_attempt(uuid,uuid,uuid,uuid)') is null then
  raise exception 'Se requiere la migración 79'; end if;
end $$;
create table if not exists public.v2_google_pending_references (
 attempt uuid primary key references public.v2_mobile_handoff_attempts(attempt) on delete cascade,
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, epoch timestamptz not null, reference_key text not null unique, purchase_reference text not null
);
create index if not exists v2_google_pending_epoch_idx on public.v2_google_pending_references(restaurant_id,epoch);
alter table public.v2_google_pending_references enable row level security;
revoke all on public.v2_google_pending_references from public,anon,authenticated,service_role;
grant select on public.v2_google_pending_references to service_role;

create or replace function public.v2_google_bind_pending_reference(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_epoch timestamptz,p_attempt uuid,p_account uuid,p_reference text)
returns boolean language plpgsql security definer set search_path='' as $$
declare ref_key text;
begin
 if p_reference is null or length(p_reference) not between 1 and 4096 or p_reference~'[[:space:][:cntrl:]]' then return false; end if;
 perform 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner for update;
 if not found then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 perform 1 from public.v2_payment_accounts a join public.v2_store_identity i on i.restaurant_id=a.restaurant_id
 where a.restaurant_id=p_restaurant and a.owner_id=p_owner and i.account_token=p_account
  and a.provider='google_play' and a.mode='live' and a.external_subscription_id is null
  and a.switch_started_at=p_epoch and a.switch_attempt=p_attempt and a.switch_pending_at is not null for update of a;
 if not found then return false; end if;
 perform 1 from public.v2_mobile_handoff_attempts where restaurant_id=p_restaurant and owner_id=p_owner
  and provider='google_play' and epoch=p_epoch and attempt=p_attempt and armed_at is not null and pending_at is not null
  and resolved_at is null for update;
 if not found or exists(select 1 from public.v2_mobile_handoff_attempts where restaurant_id=p_restaurant and epoch=p_epoch
  and attempt<>p_attempt and armed_at is not null and resolved_at is null) then return false; end if;
 ref_key:=encode(sha256(convert_to(p_reference,'UTF8')),'hex');
 insert into public.v2_google_pending_references(attempt,restaurant_id,owner_id,epoch,reference_key,purchase_reference)
  values (p_attempt,p_restaurant,p_owner,p_epoch,ref_key,p_reference) on conflict do nothing;
 return exists(select 1 from public.v2_google_pending_references where attempt=p_attempt and reference_key=ref_key
  and restaurant_id=p_restaurant and owner_id=p_owner and epoch=p_epoch and purchase_reference=p_reference);
end $$;
revoke all on function public.v2_google_bind_pending_reference(uuid,uuid,uuid,timestamptz,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.v2_google_bind_pending_reference(uuid,uuid,uuid,timestamptz,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
$unomesa_script_81$;
    IF to_regprocedure('public.v2_google_bind_pending_reference(uuid,uuid,uuid,timestamptz,uuid,uuid,text)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 81';
    END IF;
  END IF;
END
$unomesa_install_81$;

-- 82_AVISO_COBRO_APPLE_POSTERIOR.sql
DO $unomesa_install_82$
BEGIN
  IF to_regprocedure('public.v2_record_late_apple_charge(uuid,uuid,uuid,text,text,timestamptz,timestamptz,boolean)') IS NULL THEN
    EXECUTE $unomesa_script_82$
set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $$
declare original regprocedure:=to_regprocedure('public.v2_billing_source(uuid)');
begin
 if to_regclass('public.v2_apple_checkout_abandonments') is null or original is null then
  raise exception 'Se requiere la migración 80.';
 end if;
 if to_regprocedure('public.v2_billing_source_before_82(uuid)') is null then
  execute replace(pg_get_functiondef(original),'CREATE OR REPLACE FUNCTION public.v2_billing_source(',
    'CREATE OR REPLACE FUNCTION public.v2_billing_source_before_82(');
 end if;
end $$;
revoke all on function public.v2_billing_source_before_82(uuid) from public,anon,authenticated,service_role;

create table if not exists public.v2_apple_late_charges (
 original text primary key, restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, challenge uuid not null references public.v2_apple_checkout_abandonments(challenge),
 transaction_id text not null, ends_at timestamptz not null, ended boolean not null,
 recorded_at timestamptz not null default clock_timestamp()
);
create index if not exists v2_apple_late_charge_owner on public.v2_apple_late_charges(restaurant_id,owner_id) where not ended;
create index if not exists v2_apple_completed_checkout_owner on public.v2_apple_checkout_abandonments(restaurant_id,owner_id,epoch desc) where completed_at is not null;
alter table public.v2_apple_late_charges enable row level security;
revoke all on public.v2_apple_late_charges from public,anon,authenticated,service_role;

-- Both writers serialize the first binding of a live Apple original, even if the two restaurants differ.
create or replace function public.v2_guard_late_apple_claim()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.provider='apple' and new.mode='live' then
  perform pg_advisory_xact_lock(hashtextextended('uno:apple:live:'||new.external_id,0));
  if exists(select 1 from public.v2_apple_late_charges c where c.original=new.external_id and c.restaurant_id<>new.restaurant_id) then
   raise exception 'STORE_ALREADY_CLAIMED';
  end if;
 end if;
 return new;
end $$;
revoke all on function public.v2_guard_late_apple_claim() from public,anon,authenticated,service_role;
create or replace trigger v2_guard_late_apple_claim before insert or update of provider,mode,external_id,restaurant_id
 on public.v2_store_purchases for each row execute function public.v2_guard_late_apple_claim();

create or replace function public.v2_record_late_apple_charge(p_restaurant uuid,p_lease uuid,p_token uuid,p_original text,
 p_transaction text,p_purchase_at timestamptz,p_ends_at timestamptz,p_ended boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts; previous public.v2_apple_late_charges; inspected uuid;
begin
 if p_original is null or p_original !~ '^[0-9]{1,40}$' or p_transaction is null or p_transaction !~ '^[0-9]{1,40}$'
   or p_ended is null or p_ends_at is null or not isfinite(p_ends_at) then raise exception 'APPLE_RECEIPT'; end if;
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if not found or r.billing_parent_id is not null or not exists(select 1 from public.v2_store_identity i
  where i.restaurant_id=r.id and i.account_token=p_token) then return false; end if;
 perform 1 from public.v2_billing_state where restaurant_id=r.id and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into a from public.v2_payment_accounts where restaurant_id=r.id for update;
 if not found or a.owner_id is distinct from r.owner_id or a.provider not in ('google_play','lemon_squeezy') or a.mode<>'live'
   or a.switch_started_at is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('uno:apple:live:'||p_original,0));
 if exists(select 1 from public.v2_store_purchases p where p.provider='apple' and p.mode='live'
  and p.external_id=p_original and p.restaurant_id<>r.id) then return false; end if;
 select * into previous from public.v2_apple_late_charges where original=p_original for update;
 if found then
  if previous.restaurant_id<>r.id or previous.owner_id<>r.owner_id then return false; end if;
  if (previous.transaction_id,previous.ends_at,previous.ended) is distinct from (p_transaction,p_ends_at,p_ended) then
   update public.v2_apple_late_charges set transaction_id=p_transaction,ends_at=p_ends_at,ended=p_ended where original=p_original;
  end if;
  return true;
 end if;
 if p_purchase_at is null or not isfinite(p_purchase_at) or p_purchase_at>clock_timestamp() then return false; end if;
 select h.challenge into inspected from public.v2_apple_checkout_abandonments h
  where h.restaurant_id=r.id and h.owner_id=r.owner_id and h.completed_at<=a.switch_started_at
   and h.checkout_snapshot->>'accountToken'=p_token::text
   and exists(select 1 from public.v2_mobile_handoff_attempts t where t.restaurant_id=r.id and t.owner_id=r.owner_id
    and t.provider='apple' and t.epoch=h.epoch and date_trunc('milliseconds',t.armed_at)<=p_purchase_at
    and t.resolved_at=h.completed_at)
  order by h.epoch desc limit 1;
 if inspected is null then return false; end if;
 insert into public.v2_apple_late_charges(original,restaurant_id,owner_id,challenge,transaction_id,ends_at,ended)
  values(p_original,r.id,r.owner_id,inspected,p_transaction,p_ends_at,p_ended);
 return true;
end $$;
revoke all on function public.v2_record_late_apple_charge(uuid,uuid,uuid,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.v2_record_late_apple_charge(uuid,uuid,uuid,text,text,timestamptz,timestamptz,boolean) to service_role;

create or replace function public.v2_billing_source(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb:=public.v2_billing_source_before_82(p_restaurant); root uuid;
begin
 if data is null or data->>'provider' is null or data->>'provider' not in ('google_play','lemon_squeezy') then return data; end if;
 -- Enforce current ownership of both the requested restaurant and its billing root before returning the signal.
 select coalesce(r.billing_parent_id,r.id) into root from public.v2_restaurants r where r.id=p_restaurant and r.owner_id=auth.uid();
 if root is not null and exists(select 1 from public.v2_apple_late_charges c join public.v2_restaurants r on r.id=c.restaurant_id
   where c.restaurant_id=root and c.owner_id=auth.uid() and r.owner_id=c.owner_id and not c.ended) then
  return data||jsonb_build_object('late_apple_charge',true);
 end if;
 return data;
end $$;
revoke all on function public.v2_billing_source(uuid) from public,anon;
grant execute on function public.v2_billing_source(uuid) to authenticated;
notify pgrst,'reload schema';
$unomesa_script_82$;
    IF to_regprocedure('public.v2_record_late_apple_charge(uuid,uuid,uuid,text,text,timestamptz,timestamptz,boolean)') IS NULL THEN
      RAISE EXCEPTION 'No se pudo verificar la instalación de la migración 82';
    END IF;
  END IF;
END
$unomesa_install_82$;

NOTIFY pgrst, 'reload schema';
COMMIT;
