-- UnoMesa. Cambiar de tienda después de verificar el fin de una suscripción.
-- La instalación conserva las filas existentes. Ejecutar después del SQL 77.
begin;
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
commit;
