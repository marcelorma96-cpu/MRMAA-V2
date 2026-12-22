-- UnoMesa: Apple App Store y sandbox en el mismo proyecto. Aplicar una vez.
-- La instalación sólo agrega objetos de facturación. No actualiza datos existentes.
-- El backend autentica al dueño y verifica las firmas de Apple antes de v2_apple_apply.
begin;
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
commit;
