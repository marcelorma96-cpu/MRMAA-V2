-- UnoMesa. Ciclo de suscripciones Apple, Google Play y Lemon Squeezy.
-- Aplicar después de 76–83. La instalación conserva las filas existentes.
begin;
set local lock_timeout='5s';
set local statement_timeout='45s';

alter table public.v2_apple_checkout_intents
 add column if not exists first_sheet_state text,
 add column if not exists first_sheet_product text,
 add column if not exists first_sheet_started_at timestamptz;

-- La versión anterior puede seguir preparando sus hojas mientras no haya un
-- intento protegido. Un callback antiguo no debe soltar ni reemplazar el nuevo.
create or replace function public.v2_apple_protect_first_sheet() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.first_sheet_state in ('armed','pending') and new.first_sheet_state is not null
  and (new.released_at is not null or new.attempt is distinct from old.attempt or
       new.owner_id is distinct from old.owner_id or new.expires_at is distinct from old.expires_at) then
  raise exception 'APPLE_CHECKOUT_PENDING';
 end if;
 if new.attempt is distinct from old.attempt then
  new.first_sheet_state:=null; new.first_sheet_product:=null; new.first_sheet_started_at:=null;
 end if;
 return new;
end $$;
revoke all on function public.v2_apple_protect_first_sheet() from public,anon,authenticated,service_role;
create or replace trigger v2_apple_protect_first_sheet before update on public.v2_apple_checkout_intents
 for each row execute function public.v2_apple_protect_first_sheet();

create or replace function public.v2_apple_first_sheet(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid,p_product text,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare intent public.v2_apple_checkout_intents; token uuid;
begin
 if p_attempt is null or p_action is null or p_action not in ('prepare','arm','pending','cancel') then raise exception 'APPLE_ATTEMPT'; end if;
 perform 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner and billing_parent_id is null
  and access_status not in ('suspended','deleted') for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into intent from public.v2_apple_checkout_intents where restaurant_id=p_restaurant for update;
 if p_action='prepare' then
  if p_product is null or length(p_product)>140 or p_product='' then raise exception 'APPLE_PRODUCT_OR_PROOF'; end if;
  token:=public.v2_apple_prepare(p_restaurant,p_owner,p_lease);
  if intent.first_sheet_state in ('armed','pending') then
   return jsonb_build_object('accountToken',token,'restoreFirstApple',true,'firstAppleState',intent.first_sheet_state);
  end if;
  perform public.v2_apple_open_intent(p_restaurant,p_owner,p_lease,p_attempt);
  update public.v2_apple_checkout_intents set first_sheet_state='prepared',first_sheet_product=p_product,first_sheet_started_at=date_trunc('milliseconds',clock_timestamp())
   where restaurant_id=p_restaurant;
  return jsonb_build_object('accountToken',token,'firstAppleSheet',true);
 end if;
 if intent.owner_id is distinct from p_owner or intent.attempt is distinct from p_attempt or intent.released_at is not null then return 'false'::jsonb; end if;
 if p_action='arm' and intent.first_sheet_state='prepared' and intent.expires_at>now() then
  -- El plazo acotado sólo aplica hasta abrir la hoja. Una respuesta perdida o
  -- pendiente puede llegar más tarde. Esta retención no otorga un plan.
  update public.v2_apple_checkout_intents set first_sheet_state='armed',
   expires_at='9999-12-31T23:59:59Z' where restaurant_id=p_restaurant;
 elsif p_action='pending' and intent.first_sheet_state in ('armed','pending') then
  update public.v2_apple_checkout_intents set first_sheet_state='pending' where restaurant_id=p_restaurant;
 elsif p_action='cancel' and intent.first_sheet_state='armed' then
  update public.v2_apple_checkout_intents set first_sheet_state=null,released_at=now() where restaurant_id=p_restaurant;
 else return 'false'::jsonb;
 end if;
 return 'true'::jsonb;
end $$;

-- Sólo el servidor llama después de verificar las firmas, entorno, app, token,
-- original y producto de la transacción. Una renovación histórica no prueba
-- que esta hoja se cobró ni que terminó definitivamente.
create or replace function public.v2_apple_settle_first_sheet(
 p_restaurant uuid,p_lease uuid,p_token uuid,p_product text,p_purchase_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare own uuid;
begin
 select owner_id into own from public.v2_restaurants where id=p_restaurant and billing_parent_id is null for update;
 if own is null then raise exception 'STORE_LOCK'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 if p_purchase_at is null or not isfinite(p_purchase_at) or p_purchase_at>clock_timestamp() then return false; end if;
 update public.v2_apple_checkout_intents i set first_sheet_state=null,released_at=now()
 where i.restaurant_id=p_restaurant and i.owner_id=own and i.first_sheet_state in ('armed','pending')
  and i.first_sheet_product=p_product and i.first_sheet_started_at<=p_purchase_at and i.released_at is null
  and exists(select 1 from public.v2_store_identity s where s.restaurant_id=p_restaurant and s.account_token=p_token)
  and exists(select 1 from public.v2_apple_identity_owners o where o.restaurant_id=p_restaurant and o.owner_id=own);
 return found;
end $$;
revoke all on function public.v2_apple_first_sheet(uuid,uuid,uuid,uuid,text,text),
 public.v2_apple_settle_first_sheet(uuid,uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_first_sheet(uuid,uuid,uuid,uuid,text,text),
 public.v2_apple_settle_first_sheet(uuid,uuid,uuid,text,timestamptz) to service_role;

-- Otras transiciones de facturación verificadas

-- Reserve the provider and its checkout together, before the outbound payment request.
alter table public.v2_lemon_checkouts
 add column if not exists retry_cleared_at timestamptz,
 add column if not exists retry_clear_reference text;

create or replace function public.v2_lemon_prepare_checkout(
 p_restaurant uuid, p_owner uuid, p_lease uuid, p_mode text, p_attempt uuid,
 p_email text, p_store text, p_variant text, p_plan text, p_cycle text,
 p_branches integer, p_expires timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_attempt is null or nullif(trim(p_email),'') is null or p_expires is null or p_expires<=clock_timestamp()
 then raise exception 'INVALID_CHECKOUT'; end if;
 perform public.v2_pin_billing_provider(p_restaurant,'lemon_squeezy',p_mode,p_lease);
 if exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant and
    c.subscription_id is null and c.retry_cleared_at is null)
 then raise exception 'WEB_CHECKOUT_REVIEW'; end if;
 insert into public.v2_lemon_checkouts(
  id,restaurant_id,owner_id,owner_email,store_id,variant_id,plan_code,billing_cycle,branch_quantity,expires_at
 )
 select p_attempt,r.id,r.owner_id,lower(p_email),p_store,p_variant,p_plan,p_cycle,p_branches,p_expires
  from public.v2_restaurants r where r.id=p_restaurant and r.owner_id=p_owner
  and r.billing_parent_id is null and r.access_status not in ('suspended','deleted');
 if not found then raise exception 'STORE_ACCESS'; end if;
 return true;
end $$;
revoke all on function public.v2_lemon_prepare_checkout(uuid,uuid,uuid,text,uuid,text,text,text,text,text,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.v2_lemon_prepare_checkout(uuid,uuid,uuid,text,uuid,text,text,text,text,text,integer,timestamptz) to service_role;

-- Expose only pending intent flags to the authenticated owner of the billing root.
do $$
declare original regprocedure:=to_regprocedure('public.v2_billing_source(uuid)');
begin
 if to_regprocedure('public.v2_billing_source_before_checkout_84(uuid)') is null then
  execute replace(pg_get_functiondef(original),'CREATE OR REPLACE FUNCTION public.v2_billing_source(',
    'CREATE OR REPLACE FUNCTION public.v2_billing_source_before_checkout_84(');
 end if;
end $$;
revoke all on function public.v2_billing_source_before_checkout_84(uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_billing_source(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb:=public.v2_billing_source_before_checkout_84(p_restaurant); root uuid; sheet text;
begin
 if data is null or auth.uid() is null then return data; end if;
 select b.id into root from public.v2_restaurants r
 join public.v2_restaurants b on b.id=coalesce(r.billing_parent_id,r.id)
 where r.id=p_restaurant and b.owner_id=auth.uid() and r.owner_id=auth.uid();
 if root is null then return data; end if;
 if data->>'provider'='lemon_squeezy' and (data->>'has_subscription')::boolean is not true and exists(
   select 1 from public.v2_lemon_checkouts c where c.restaurant_id=root and c.owner_id=auth.uid()
    and c.subscription_id is null and c.retry_cleared_at is null
 ) then
  return data||jsonb_build_object('checkout_pending',true,'can_switch_provider',false);
 end if;
 if data->>'provider' is null and not exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=root) then
  select i.first_sheet_state into sheet from public.v2_apple_checkout_intents i
   where i.restaurant_id=root and i.owner_id=auth.uid() and i.released_at is null and i.first_sheet_state in ('armed','pending');
  if sheet is not null then return data||jsonb_build_object('first_apple_state',sheet); end if;
 end if;
 return data;
end $$;
revoke all on function public.v2_billing_source(uuid) from public,anon;
grant execute on function public.v2_billing_source(uuid) to authenticated;

-- A support operator may record Lemon's confirmation for one expired URL.
-- The reference must identify Lemon's written finding that the specific checkout
-- has no order, charge or pending payment, including purchases under another email.
-- Never call this based solely on a customer's statement or an email search.
create or replace function public.v2_lemon_confirm_unpaid_checkout(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid,p_checkout text,p_support_reference text
) returns boolean language plpgsql security definer set search_path='' as $$
declare a public.v2_payment_accounts; c public.v2_lemon_checkouts; instant timestamptz:=clock_timestamp();
begin
 if p_support_reference is null or length(trim(p_support_reference)) not between 6 and 200 or
    nullif(trim(p_checkout),'') is null then raise exception 'LEMON_SUPPORT_REFERENCE'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>instant for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 perform 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner and billing_parent_id is null
  and access_status not in ('suspended','deleted') for update;
 if not found or public.v2_billing_exempt(p_restaurant) is not false then raise exception 'STORE_ACCESS'; end if;
 select * into strict c from public.v2_lemon_checkouts where id=p_attempt and restaurant_id=p_restaurant
  and owner_id=p_owner and checkout_id=p_checkout for update;
 if c.subscription_id is not null or c.order_id is not null or c.checkout_url is null or
    c.expires_at is null or c.expires_at>instant then raise exception 'LEMON_CHECKOUT_IN_USE'; end if;
 if c.retry_cleared_at is not null then
  if c.retry_clear_reference is distinct from trim(p_support_reference) then raise exception 'LEMON_SUPPORT_REFERENCE'; end if;
  return true;
 end if;
 update public.v2_lemon_checkouts set retry_cleared_at=instant,retry_clear_reference=trim(p_support_reference)
  where id=p_attempt and restaurant_id=p_restaurant;
 select * into a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if a.provider='lemon_squeezy' and a.owner_id=p_owner and a.mode='live' and a.external_subscription_id is null and
    a.external_customer_id is null and not exists(select 1 from public.v2_lemon_checkouts other
     where other.restaurant_id=p_restaurant and other.subscription_id is null and other.retry_cleared_at is null) and
    exists(select 1 from public.v2_restaurants r where r.id=p_restaurant and r.lemon_subscription_id is null
      and r.lemon_customer_id is null and r.stripe_subscription_id is null)
 then
  -- Existing SQL 78 can transfer this proven empty reservation under a fresh owner's checkout.
  update public.v2_payment_accounts set switch_started_at=coalesce(switch_started_at,instant),switch_released_at=instant
   where restaurant_id=p_restaurant;
 end if;
 return true;
end $$;
revoke all on function public.v2_lemon_confirm_unpaid_checkout(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.v2_lemon_confirm_unpaid_checkout(uuid,uuid,uuid,uuid,text,text) to service_role;

-- Aplicar la protección también al cambiar de proveedor desde otro dispositivo.
do $web_hold$
declare
 signature regprocedure:='public.v2_billing_source_releasable(public.v2_restaurants,public.v2_payment_accounts)'::regprocedure;
 definition text:=pg_get_functiondef(signature);
 prior text:='if a.external_subscription_id is null then';
 guarded text:='if a.external_subscription_id is null then
  if a.provider=''lemon_squeezy'' and exists(select 1 from public.v2_lemon_checkouts c
    where c.restaurant_id=r.id and c.subscription_id is null and c.retry_cleared_at is null)
  then return false; end if;';
begin
 if strpos(definition,guarded)>0 then return; end if;
 if strpos(definition,prior)=0 then raise exception 'Se requiere la función de cambio de proveedor de la migración 78.'; end if;
 execute replace(definition,prior,guarded);
end;
$web_hold$;

-- Una factura Lemon pagada consume la prueba original. Acreditar ese hecho
-- sólo después de comprobar proveedor, restaurante, titular, factura y orden.
-- Sin backfill: una compra abandonada o una factura impaga no son evidencia.
alter table public.v2_lemon_terminal_sources
 add column if not exists first_live_payment_seen_at timestamptz;

create or replace function public.v2_billing_mark_lemon_verified(
 p_restaurant uuid,p_lease uuid,p_mode text,p_external text,p_terminal boolean,p_was_paid boolean)
returns boolean language plpgsql security definer set search_path='' as $lemon_verify$
begin
 -- La función previa bloquea y comprueba la fuente canónica y el arrendamiento.
 perform public.v2_billing_mark_lemon_terminal(p_restaurant,p_lease,p_mode,p_external,p_terminal);
 if p_mode='live' and p_was_paid is true then
  update public.v2_lemon_terminal_sources set first_live_payment_seen_at=clock_timestamp()
   where restaurant_id=p_restaurant and mode=p_mode and external_subscription_id=p_external
     and first_live_payment_seen_at is null;
 end if;
 return true;
end;
$lemon_verify$;
revoke all on function public.v2_billing_mark_lemon_verified(uuid,uuid,text,text,boolean,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.v2_billing_mark_lemon_verified(uuid,uuid,text,text,boolean,boolean) to service_role;

-- Conservar el control anterior, incluidas las suspensiones, MFA y delegación
-- a la sucursal raíz. El OID público sigue siendo el mismo para sus llamadores.
do $save_billing_guard$
declare installed regprocedure:=to_regprocedure('public.v2_billing_can_write_single(uuid)');
begin
 if to_regprocedure('public.v2_billing_can_write_single_before_84(uuid)') is null then
  execute replace(pg_get_functiondef(installed),'CREATE OR REPLACE FUNCTION public.v2_billing_can_write_single(',
    'CREATE OR REPLACE FUNCTION public.v2_billing_can_write_single_before_84(');
 end if;
end;
$save_billing_guard$;
revoke all on function public.v2_billing_can_write_single_before_84(uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_billing_can_write_single(p_restaurant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $lemon_guard$
declare allowed boolean:=public.v2_billing_can_write_single_before_84(p_restaurant);
begin
 if allowed is not true then return allowed; end if;
 return not exists (
  select 1 from public.v2_lemon_terminal_sources t join public.v2_restaurants r on r.id=t.restaurant_id
  where r.id=p_restaurant and t.first_live_payment_seen_at is not null
    and r.billing_enforcement_enabled is true and r.trial_ends_at>now()
    and public.v2_billing_exempt_single(r.id) is false
    and ((r.subscription_status='active' and r.billing_current_period_end>now())
      or (r.subscription_status='past_due' and r.grace_ends_at>now())) is not true
 );
end;
$lemon_guard$;
revoke all on function public.v2_billing_can_write_single(uuid) from public,anon,authenticated;

-- Un enlace web ya cobrado y retirado por el cambio verificado de tienda
-- conserva su fila histórica. Su fecha de cierre original puede ser futura.
do $retired_checkout$
declare
 signature text;
 definition text;
 previous_clause text := 'exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant and c.expires_at>now())';
 new_clause text := 'exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant and c.expires_at>now()
   and not exists(select 1 from public.v2_billing_source_history h where h.restaurant_id=c.restaurant_id
    and h.owner_id=c.owner_id and h.provider=''lemon_squeezy'' and h.mode=''live''
    and h.external_subscription_id=c.subscription_id))';
begin
 foreach signature in array array[
  'public.v2_apple_prepare(uuid,uuid,uuid)',
  'public.v2_apple_apply(uuid,uuid,uuid,text,text,text,text,text,text,boolean,timestamptz,boolean,boolean,boolean,integer,text)'] loop
  select pg_get_functiondef(signature::regprocedure) into definition;
  if strpos(definition,new_clause)>0 then continue; end if;
  if strpos(definition,previous_clause)=0 then raise exception 'Unexpected Lemon checkout guard in %',signature; end if;
  execute replace(definition,previous_clause,new_clause);
 end loop;
end;
$retired_checkout$;

-- Recuperación individual de una primera hoja Apple. Reutiliza el desafío y el aviso privado de las migraciones 80 y 82.
create or replace function public.v2_apple_first_sheet_recovery_core(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_challenge uuid,p_evidence text,p_support jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r public.v2_restaurants; i public.v2_apple_checkout_intents;
 h public.v2_apple_checkout_abandonments; token uuid; frozen jsonb; stamp timestamptz:=clock_timestamp();
begin
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if not found or r.owner_id is distinct from p_owner or p_owner is null or r.billing_parent_id is not null
    or r.access_status in ('suspended','deleted') or public.v2_billing_exempt(r.id) is not false then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=r.id and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 if p_challenge is not null then
  if p_evidence is null or p_evidence not in ('store_restore','owner_checked_history') then raise exception 'BILLING_RECOVERY_CONFIRM'; end if;
  select * into h from public.v2_apple_checkout_abandonments where restaurant_id=r.id and owner_id=p_owner
   and challenge=p_challenge and checkout_snapshot->>'kind'='first_apple_sheet' for update;
  if not found then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
  if h.completed_at is not null then return jsonb_build_object('released',true); end if;
  if h.requested_at+interval '10 minutes'<=stamp then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 elsif p_evidence is not null then raise exception 'BILLING_RECOVERY_CONFIRM';
 end if;
 select * into i from public.v2_apple_checkout_intents where restaurant_id=r.id for update;
 if not found or i.owner_id is distinct from p_owner or i.released_at is not null or i.first_sheet_started_at is null
    or i.first_sheet_product is null or i.first_sheet_state is null then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 if (p_support is null and i.first_sheet_state<>'armed') or (p_support is not null and i.first_sheet_state<>'pending')
  then raise exception 'BILLING_RECOVERY_PENDING'; end if;
 select s.account_token into token from public.v2_store_identity s join public.v2_apple_identity_owners o using(restaurant_id)
  where s.restaurant_id=r.id and o.owner_id=p_owner;
 if token is null or r.stripe_subscription_id is not null or r.lemon_subscription_id is not null
  or r.billing_current_period_end>now() or r.grace_ends_at>now()
  or exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=r.id)
  or exists(select 1 from public.v2_billing_state b where b.restaurant_id=r.id and b.pending_plan_change is not null)
  or exists(select 1 from public.v2_store_purchases p where p.restaurant_id=r.id and p.mode='live')
  or exists(select 1 from public.v2_mobile_handoff_attempts a where a.restaurant_id=r.id and a.resolved_at is null)
  or exists(select 1 from public.v2_lemon_checkouts l where l.restaurant_id=r.id and l.subscription_id is null and l.expires_at>now())
  then raise exception 'BILLING_RECOVERY_PENDING'; end if;
 if exists(select 1 from public.v2_apple_sandbox_accounts s where s.restaurant_id=r.id
  and (s.is_ended is not true or s.verified_until>now())) then raise exception 'BILLING_RECOVERY_SANDBOX'; end if;
 frozen:=jsonb_build_object('kind','first_apple_sheet','accountToken',token,'attempt',i.attempt,'product',i.first_sheet_product,
                            'startedAt',i.first_sheet_started_at,'state',i.first_sheet_state);
 if p_support is not null then
  -- Service support already matched Apple's written decision and the owner's store history to this one sheet.
  if (p_support->>'accountToken') is distinct from token::text or (p_support->>'attempt') is distinct from i.attempt::text
    or (p_support->>'product') is distinct from i.first_sheet_product or (p_support->>'startedAt')::timestamptz is distinct from i.first_sheet_started_at
    or (p_support->>'verifiedAt')::timestamptz is null or (p_support->>'verifiedAt')::timestamptz not between i.first_sheet_started_at and stamp
    or coalesce(p_support->>'outcome','') not in ('denied','withdrawn') or coalesce(p_support->>'environment','') not in ('Sandbox','Production')
    or (p_support->>'ownerHistoryChecked') is distinct from 'true'
    or length(trim(coalesce(p_support->>'appleCase',''))) not between 4 and 160
    or length(trim(coalesce(p_support->>'verifiedBy',''))) not between 3 and 140 then raise exception 'BILLING_RECOVERY_CONFIRM'; end if;
  frozen:=frozen||jsonb_build_object('support',p_support);
 end if;
 if p_challenge is null then
  insert into public.v2_apple_checkout_abandonments(restaurant_id,owner_id,epoch,checkout_snapshot,requested_at)
  values(r.id,p_owner,i.first_sheet_started_at,frozen,stamp)
  on conflict(restaurant_id) where completed_at is null do update set challenge=excluded.challenge,owner_id=excluded.owner_id,
   epoch=excluded.epoch,checkout_snapshot=excluded.checkout_snapshot,requested_at=excluded.requested_at returning * into h;
  if p_support is null then return jsonb_build_object('challenge',h.challenge,'accountToken',token); end if;
 elsif h.checkout_snapshot is distinct from frozen then raise exception 'BILLING_RECOVERY_CHANGED';
 end if;
 update public.v2_apple_checkout_intents set first_sheet_state=null,released_at=stamp where restaurant_id=r.id and attempt=i.attempt;
 update public.v2_apple_checkout_abandonments set completed_at=stamp,evidence=coalesce(p_evidence,'owner_checked_history') where challenge=h.challenge;
 return jsonb_build_object('released',true);
end $$;
revoke all on function public.v2_apple_first_sheet_recovery_core(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;

create or replace function public.v2_apple_recover_first_sheet(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_challenge uuid,p_evidence text)
returns jsonb language sql security definer set search_path='' as $$
 select public.v2_apple_first_sheet_recovery_core(p_restaurant,p_owner,p_lease,p_challenge,p_evidence,null)
$$;
revoke all on function public.v2_apple_recover_first_sheet(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_recover_first_sheet(uuid,uuid,uuid,uuid,text) to service_role;

-- Sin endpoint cliente. La referencia de Apple se conserva solo en la auditoría restringida.
create or replace function public.v2_apple_support_resolve_denied_first_sheet(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid,p_token uuid,p_product text,p_started_at timestamptz,
 p_environment text,p_outcome text,p_apple_case text,p_verified_by text,p_verified_at timestamptz,p_owner_history_checked boolean)
returns jsonb language sql security definer set search_path='' as $$
 select public.v2_apple_first_sheet_recovery_core(p_restaurant,p_owner,p_lease,null,null,
  jsonb_build_object('attempt',p_attempt,'accountToken',p_token,'product',p_product,'startedAt',p_started_at,
   'environment',p_environment,'outcome',p_outcome,'appleCase',p_apple_case,'verifiedBy',p_verified_by,
   'verifiedAt',p_verified_at,'ownerHistoryChecked',p_owner_history_checked))
$$;
revoke all on function public.v2_apple_support_resolve_denied_first_sheet(uuid,uuid,uuid,uuid,uuid,text,timestamptz,text,text,text,text,timestamptz,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_support_resolve_denied_first_sheet(uuid,uuid,uuid,uuid,uuid,text,timestamptz,text,text,text,text,timestamptz,boolean) to service_role;

-- Only a verified live Apple transaction can be recorded. The selected commercial provider and its access stay authoritative.
create or replace function public.v2_record_late_apple_first_charge(
 p_restaurant uuid,p_lease uuid,p_token uuid,p_original text,p_transaction text,p_product text,p_first_at timestamptz,
 p_ends_at timestamptz,p_ended boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare own uuid; challenge_id uuid; prior public.v2_apple_late_charges;
begin
 if p_original is null or p_original !~ '^[0-9]{1,40}$' or p_transaction is null or p_transaction !~ '^[0-9]{1,40}$'
  or p_ends_at is null or not isfinite(p_ends_at) or p_ended is null then raise exception 'APPLE_RECEIPT'; end if;
 select r.owner_id into own from public.v2_restaurants r where r.id=p_restaurant and r.billing_parent_id is null for update;
 if not found or own is null or not exists(select 1 from public.v2_store_identity s join public.v2_apple_identity_owners o using(restaurant_id)
  where s.restaurant_id=p_restaurant and s.account_token=p_token and o.owner_id=own) then return false; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 if not exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=p_restaurant and a.owner_id=own and a.mode='live'
  and a.provider in ('google_play','lemon_squeezy')) then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('uno:apple:live:'||p_original,0));
 if exists(select 1 from public.v2_store_purchases p where p.provider='apple' and p.mode='live' and p.external_id=p_original)
  then return false; end if;
 select * into prior from public.v2_apple_late_charges where original=p_original for update;
 if found then
  if prior.restaurant_id<>p_restaurant or prior.owner_id<>own or not exists(select 1 from public.v2_apple_checkout_abandonments h
    where h.challenge=prior.challenge and h.checkout_snapshot->>'kind'='first_apple_sheet') then return false; end if;
  if (prior.transaction_id,prior.ends_at,prior.ended) is distinct from (p_transaction,p_ends_at,p_ended) then
   update public.v2_apple_late_charges set transaction_id=p_transaction,ends_at=p_ends_at,ended=p_ended where original=p_original;
  end if;
  return true;
 end if;
 if p_first_at is null or not isfinite(p_first_at) or p_first_at>clock_timestamp() or p_product is null then return false; end if;
 select h.challenge into challenge_id from public.v2_apple_checkout_abandonments h
  where h.restaurant_id=p_restaurant and h.owner_id=own and h.completed_at is not null and h.epoch<=p_first_at
   and h.checkout_snapshot->>'kind'='first_apple_sheet' and h.checkout_snapshot->>'accountToken'=p_token::text
   and h.checkout_snapshot->>'product'=p_product
  order by h.epoch desc limit 1;
 if challenge_id is null then return false; end if;
 insert into public.v2_apple_late_charges(original,restaurant_id,owner_id,challenge,transaction_id,ends_at,ended)
  values(p_original,p_restaurant,own,challenge_id,p_transaction,p_ends_at,p_ended);
 return true;
end $$;
revoke all on function public.v2_record_late_apple_first_charge(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.v2_record_late_apple_first_charge(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,boolean) to service_role;

notify pgrst,'reload schema';
commit;
