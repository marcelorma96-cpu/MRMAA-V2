-- UnoMesa: uso del plan Apple Sandbox por su propietario en su sesión autenticada.
-- Instalar después de 76–82. La instalación no actualiza filas de restaurantes, cuentas ni suscripciones.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '45s';
do $preflight$
begin
 if to_regprocedure('public.v2_record_late_apple_charge(uuid,uuid,uuid,text,text,timestamptz,timestamptz,boolean)') is null
   or to_regprocedure('public.v2_session_is_active(uuid,uuid)') is null
   or to_regprocedure('public.v2_billing_source_releasable(public.v2_restaurants,public.v2_payment_accounts)') is null
 then raise exception 'Missing existing subscription or session functions'; end if;
end $preflight$;

create table if not exists public.v2_apple_sandbox_session_access (
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 original_id text not null check (original_id ~ '^[0-9]{1,40}$'),
 product_id text not null,
 signed_period_end timestamptz not null,
 verified_at timestamptz not null,
 refresh_before timestamptz not null,
 primary key (restaurant_id,owner_id,session_id),
 check (refresh_before <= signed_period_end and refresh_before <= verified_at + interval '3 minutes')
);
create index if not exists v2_apple_sandbox_session_lookup on public.v2_apple_sandbox_session_access(session_id,owner_id,refresh_before);
alter table public.v2_apple_sandbox_session_access enable row level security;
revoke all on table public.v2_apple_sandbox_session_access from public, anon, authenticated, service_role;

-- Public catalog IDs exactly as accepted in SQL 76, without hosted catalog writes.
create or replace function public.v2_apple_sandbox_product(p_product text,
 out plan text, out cycle text, out seats integer)
language sql immutable set search_path='' as $$
 select split_part(p_product,'.',3),regexp_replace(p_product,'^.*\.',''),
   case when split_part(p_product,'.',4) like 'branches%' then substring(split_part(p_product,'.',4) from 9)::integer else 1 end
 where p_product ~ '^com\.unomesa\.((basic|intermediate|advanced)\.(month|year)|advanced\.branches([2-9]|[1-8][0-9]|9[0-5])\.month)$';
$$;
revoke all on function public.v2_apple_sandbox_product(text) from public, anon, authenticated, service_role;

-- Commercial source checks stay independent from all operational RPCs.
create or replace function public.v2_apple_session_source(r public.v2_restaurants)
returns text language plpgsql stable security definer set search_path='' as $$
declare a public.v2_payment_accounts;
begin
 if r.id is null or r.billing_parent_id is not null or r.owner_id is null
 or r.billing_enforcement_enabled is not true or r.access_status in ('suspended','deleted')
 or public.v2_billing_exempt_single(r.id) is not false or r.stripe_subscription_id is not null
 or (((r.subscription_status='active' and r.billing_current_period_end>now())
   or (r.subscription_status='past_due' and r.grace_ends_at>now())) and public.v2_apple_legacy_trial(r.id,true) is null)
 or exists (select 1 from public.v2_store_purchases p where p.restaurant_id=r.id and p.mode='live'
   and p.is_ended is false and p.verified_until>now())
 or exists (select 1 from public.v2_billing_state bs where bs.restaurant_id=r.id and bs.pending_plan_change is not null)
 or exists (select 1 from public.v2_lemon_checkouts c where c.restaurant_id=r.id and c.subscription_id is null and c.expires_at>now())
 then return null; end if;
 select * into a from public.v2_payment_accounts where restaurant_id=r.id;
 if a.restaurant_id is null then return case when r.lemon_subscription_id is null then 'apple' end; end if;
 if a.owner_id is distinct from r.owner_id then return null; end if;
 if a.provider='apple' and r.lemon_subscription_id is null and a.mode='test' then return 'apple'; end if;
 if a.provider='apple' and r.lemon_subscription_id is null and a.mode='live' and a.external_subscription_id is null
 and a.switch_started_at is null then return 'apple'; end if;
 if a.provider in ('apple','lemon_squeezy','google_play') and public.v2_billing_source_releasable(r,a) is true then
  return case when a.provider='apple' then 'apple' else 'released' end;
 end if;
 return null;
end;
$$;
revoke all on function public.v2_apple_session_source(public.v2_restaurants) from public, anon, authenticated, service_role;

-- Before SQL76 the store account captured the verified owner at checkout. Ownership
-- transfers do not rewrite that payment identity. Follow SQL76's fallback only
-- for the exact existing Sandbox original, with no newer identity-owner row.
create or replace function public.v2_apple_session_owns_original(root_id uuid,uid uuid,original text)
returns boolean language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from public.v2_apple_identity_owners where restaurant_id=root_id)
 then exists(select 1 from public.v2_apple_identity_owners where restaurant_id=root_id and owner_id=uid)
 else exists(select 1 from public.v2_payment_accounts a join public.v2_store_purchases p
   on p.restaurant_id=a.restaurant_id and p.provider=a.provider and p.mode=a.mode and p.external_id=a.external_subscription_id
   where a.restaurant_id=root_id and a.owner_id=uid and a.provider='apple' and a.mode='test'
    and a.external_subscription_id=original) end;
$$;
revoke all on function public.v2_apple_session_owns_original(uuid,uuid,text) from public,anon,authenticated,service_role;

-- Service-only. Its six arguments must come from the authenticated session and Apple's freshly
-- verified current Sandbox entitlement, not request-body identity, tier, product or expiration.
-- v2_apple_identity_owners and the immutable environment-specific claim prevent recycling a receipt.
create or replace function public.v2_apple_activate_session(
 p_restaurant uuid,p_owner uuid,p_session uuid,p_original text,p_product text,p_until timestamptz)
returns timestamptz language plpgsql volatile security definer set search_path='' as $$
declare r public.v2_restaurants; sh public.v2_apple_sandbox_accounts; cp public.v2_store_purchases;
        route text; deadline timestamptz; canonical record; ts timestamptz := clock_timestamp();
begin
 if p_owner is null or p_session is null or p_original is null or p_original !~ '^[0-9]{1,40}$'
 or p_until is null or not isfinite(p_until) or p_until<=ts then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 select * into canonical from public.v2_apple_sandbox_product(p_product);
 if canonical.plan is null then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 select * into r from public.v2_restaurants where id=p_restaurant for share;
 if r.id is null or r.billing_parent_id is not null or r.owner_id is distinct from p_owner or public.v2_session_is_active(p_session,p_owner) is not true
 or not exists(select 1 from public.v2_members where restaurant_id=p_restaurant and user_id=p_owner and status='activo' and role in ('administrador','admin'))
 then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 -- A legacy test period can look active in the old restaurant columns after
 -- ownership transfer. It is not evidence that the new owner bought the receipt.
 if exists(select 1 from public.v2_payment_accounts where restaurant_id=p_restaurant and provider='apple'
  and mode='test' and external_subscription_id=p_original and owner_id is distinct from p_owner)
 or exists(select 1 from public.v2_apple_identity_owners where restaurant_id=p_restaurant and owner_id is distinct from p_owner)
 then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 -- Only the paid source or pilot entitlement applies on already covered restaurants.
 if r.billing_enforcement_enabled is not true or public.v2_billing_exempt_single(r.id) is true
   or (((r.subscription_status='active' and r.billing_current_period_end>ts)
    or (r.subscription_status='past_due' and r.grace_ends_at>ts)) and public.v2_apple_legacy_trial(r.id,true) is null)
   or exists(select 1 from public.v2_store_purchases where restaurant_id=p_restaurant and mode='live' and not is_ended and verified_until>ts)
 then return null; end if;
 if public.v2_apple_session_owns_original(p_restaurant,p_owner,p_original) is not true
 or not exists(select 1 from public.v2_store_identity where restaurant_id=p_restaurant)
 then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 route:=public.v2_apple_session_source(r);
 select * into sh from public.v2_apple_sandbox_accounts where restaurant_id=p_restaurant and external_subscription_id=p_original for share;
 select * into cp from public.v2_store_purchases where provider='apple' and mode='test' and restaurant_id=p_restaurant and external_id=p_original for share;
 if route is null or sh.restaurant_id is null or cp.restaurant_id is null then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 deadline:=least(p_until,ts+interval '3 minutes');
 if route='apple' then
  if sh.is_active is not true or sh.is_ended is not false or cp.is_ended is not false
   or cp.product_id is distinct from p_product or sh.product_id is distinct from p_product
   or sh.plan_code is distinct from canonical.plan or sh.verified_until is null or cp.verified_until is null
   then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
  deadline:=least(deadline,sh.verified_until,cp.verified_until);
 end if;
 if deadline<=ts then raise exception 'STORE_SESSION_INELIGIBLE'; end if;
 insert into public.v2_apple_sandbox_session_access as previous
 (restaurant_id,owner_id,session_id,original_id,product_id,signed_period_end,verified_at,refresh_before)
 values (p_restaurant,p_owner,p_session,p_original,p_product,p_until,ts,deadline)
 on conflict(restaurant_id,owner_id,session_id) do update set
  original_id=excluded.original_id,product_id=excluded.product_id,signed_period_end=excluded.signed_period_end,
  verified_at=excluded.verified_at,refresh_before=excluded.refresh_before
 where previous.verified_at<=excluded.verified_at;
 return deadline;
end;
$$;
revoke all on function public.v2_apple_activate_session(uuid,uuid,uuid,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_activate_session(uuid,uuid,uuid,text,text,timestamptz) to service_role;

-- Called after cancellation/expiry is verified; disabling renewal alone does not revoke access.
-- Service may revoke all sessions of the exact former original after a terminal store update.
create or replace function public.v2_apple_end_session_access(p_restaurant uuid,p_original text)
returns void language sql volatile security definer set search_path='' as $$
 update public.v2_apple_sandbox_session_access set refresh_before=least(refresh_before,clock_timestamp())
 where restaurant_id=p_restaurant and original_id=p_original and refresh_before>now();
$$;
revoke all on function public.v2_apple_end_session_access(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_end_session_access(uuid,text) to service_role;

create or replace function public.v2_apple_session_scope(p_restaurant uuid,uid uuid,sid uuid)
returns public.v2_apple_sandbox_session_access
language plpgsql stable security definer set search_path='' as $$
declare r public.v2_restaurants; selected public.v2_restaurants;
        g public.v2_apple_sandbox_session_access; sh public.v2_apple_sandbox_accounts; cp public.v2_store_purchases; route text;
begin
 if uid is null then return null; end if;
 if sid is null or not exists(select 1 from public.v2_apple_sandbox_session_access where session_id=sid and owner_id=uid and refresh_before>statement_timestamp()) then return null; end if;
 if public.v2_session_is_active(sid,uid) is not true then return null; end if;
 select * into selected from public.v2_restaurants where id=p_restaurant;
 if selected.id is null or selected.access_status in ('suspended','deleted') then return null; end if;
 select * into g from public.v2_apple_sandbox_session_access where restaurant_id=coalesce(selected.billing_parent_id,selected.id)
 and owner_id=uid and session_id=sid and refresh_before>statement_timestamp();
 if g.restaurant_id is null then return null; end if;
 select * into r from public.v2_restaurants where id=g.restaurant_id and owner_id=uid;
 if r.id is null or not exists(select 1 from public.v2_members where restaurant_id=r.id and user_id=uid and role in ('administrador','admin') and status='activo')
 or public.v2_apple_session_owns_original(r.id,uid,g.original_id) is not true
 then return null; end if;
 if selected.id<>r.id and (not exists(select 1 from public.v2_members where restaurant_id=selected.id and user_id=uid and role in ('administrador','admin') and status='activo')
 or not exists(select 1 from public.v2_branches b,public.v2_apple_sandbox_product(g.product_id) p where b.root_id=r.id
 and b.restaurant_id=selected.id and b.status='active' and b.deleted_at is null and b.slot<=p.seats))
 then return null; end if;
 route:=public.v2_apple_session_source(r);
 if route is null then return null; end if;
 select * into sh from public.v2_apple_sandbox_accounts where restaurant_id=r.id and external_subscription_id=g.original_id;
 select * into cp from public.v2_store_purchases where provider='apple' and mode='test' and restaurant_id=r.id and external_id=g.original_id;
 if sh.restaurant_id is null or cp.restaurant_id is null then return null; end if;
 -- An expired external provider can prevent persisting a new Sandbox period; only a fresh
 -- verified response may override the older snapshot, for this session's short lease.
 if route='apple' or greatest(sh.checked_at,cp.checked_at)>g.verified_at then
  if sh.is_active is not true or sh.is_ended is not false or cp.is_ended is not false
   or cp.product_id is distinct from g.product_id or sh.product_id is distinct from g.product_id
   or coalesce(least(cp.verified_until,sh.verified_until)>statement_timestamp(),false) is not true
   or sh.verified_until is null or cp.verified_until is null then return null; end if;
 end if;
 return g;
end;
$$;
revoke all on function public.v2_apple_session_scope(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_apple_session_grant(p_restaurant uuid) returns public.v2_apple_sandbox_session_access
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid;
begin
 if auth.role() is distinct from 'authenticated' or uid is null then return null; end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if sid is null or not exists(select 1 from public.v2_apple_sandbox_session_access where session_id=sid and owner_id=uid and refresh_before>statement_timestamp()) then return null; end if;
 if public.v2_mfa_session_allowed() is not true or public.v2_is_support_agent() is true then return null; end if;
 return public.v2_apple_session_scope(p_restaurant,uid,sid);
end;
$$;
revoke all on function public.v2_apple_session_grant(uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_apple_session_plan(p_restaurant uuid) returns text
language sql stable security definer set search_path='' as $$
 select p.plan from public.v2_apple_sandbox_product((public.v2_apple_session_grant(p_restaurant)).product_id) p;
$$;
revoke all on function public.v2_apple_session_plan(uuid) from public,anon,authenticated,service_role;

-- Fallback calls existing commercial computations, keeping billing subscriptions, trials,
-- entitlements, entitlements on other sessions, and source/provider handoff queries separate.
create or replace function public.v2_operational_can_write(p_restaurant uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.v2_apple_session_plan(p_restaurant) is not null or public.v2_billing_can_write(p_restaurant);
$$;
create or replace function public.v2_operational_can_read(p_restaurant uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.v2_apple_session_plan(p_restaurant) is not null or public.v2_trial_access_allowed(p_restaurant);
$$;
create or replace function public.v2_operational_has_schedules(p_restaurant uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.v2_apple_session_plan(p_restaurant) in ('intermediate','advanced'),public.v2_plan_has_schedules(p_restaurant));
$$;
create or replace function public.v2_operational_user_limit(p_restaurant uuid) returns integer
language sql stable security definer set search_path='' as $$
 select case public.v2_apple_session_plan(p_restaurant) when 'basic' then 1 when 'intermediate' then 5 when 'advanced' then 15 else public.v2_plan_user_limit(p_restaurant) end;
$$;
revoke all on function public.v2_operational_can_write(uuid),public.v2_operational_can_read(uuid),
 public.v2_operational_has_schedules(uuid),public.v2_operational_user_limit(uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_application_access(p_restaurant uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account jsonb:=public.v2_account_billing(p_restaurant); g public.v2_apple_sandbox_session_access; product record;
begin
 if account is null or account->>'id' is distinct from p_restaurant::text then return account; end if;
 g:=public.v2_apple_session_grant(p_restaurant);
 if g.restaurant_id is null then return account; end if;
 select * into product from public.v2_apple_sandbox_product(g.product_id);
 return account||jsonb_build_object('plan_code',product.plan,'billing_cycle',product.cycle,'can_write',true,
  'branch_can_read',true,'branch_enabled',true,'branch_capacity',product.seats,'subscription_status','active',
  'access_status','active','billing_current_period_end',g.signed_period_end,'sandbox_session',true,
  'sandbox_refresh_before',g.refresh_before);
end;
$$;
revoke all on function public.v2_application_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.v2_application_access(uuid) to authenticated;

-- Parte de la migración 83. El archivo principal aporta la transacción y los helpers.
-- Modifica el cuerpo de los controles operativos que ya usa esta instalación.
-- Mantiene OID, trigger, políticas, firma, permisos, definidor y search_path.
-- Las RPC de enlace y configuración son SECURITY INVOKER. Este booleano completo
-- conserva el alcance JWT; su ruta comercial usa el mismo control de metadatos.
-- Solo devuelve el plan de esta sesión después de comprobar propietario, restaurante,
-- sesión y vigencia. El detalle interno y las tablas siguen siendo privados.
grant execute on function public.v2_operational_can_write(uuid),public.v2_apple_session_plan(uuid) to authenticated;
do $adapters$
declare
  entry record;
  target regprocedure;
  def text;
  src text;
  patched text;
begin
  for entry in select * from (values
    ('v2_guard_paid_write()', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', true),
    ('v2_guard_paid_write()', 'public.v2_plan_has_schedules(', 'public.v2_operational_has_schedules(', true),
    ('v2_guard_member_limit()', 'public.v2_plan_user_limit(', 'public.v2_operational_user_limit(', false),
    ('v2_accessible_restaurants(text[],boolean)', 'public.v2_trial_access_allowed(', 'public.v2_operational_can_read(', true),
    ('v2_accessible_restaurants(text[],boolean)', 'r.plan_code in (''intermediate'',''advanced'')',
      'coalesce(public.v2_apple_session_plan(r.id),r.plan_code::text) in (''intermediate'',''advanced'')', true),
    ('v2_has_role(uuid,text[])', 'public.v2_trial_access_allowed(', 'public.v2_operational_can_read(', false),
    ('v2_guard_resource_limit()', 'select r.plan_code into plan',
      'select coalesce(public.v2_apple_session_plan(r.id),r.plan_code::text) into plan', false),
    ('v2_link_reservation_quote(uuid,uuid,uuid)', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', false),
    ('v2_save_reservation_quote(uuid,uuid,uuid,uuid,jsonb,jsonb)', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', false),
    ('v2_quick_setup(uuid,jsonb)', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', false),
    ('v2_quick_setup(uuid,jsonb)', 'team:=r.plan_code', 'team:=coalesce(public.v2_apple_session_plan(p_restaurant),r.plan_code::text)', false),
    ('v2_all_quotes_report_rows(uuid,text,date,date,text,integer,integer)', 'and plan_code=''advanced''',
      'and coalesce(public.v2_apple_session_plan(p_restaurant_id),plan_code::text)=''advanced''', false),
    ('v2_operational_report_rows(uuid,text,date,date,text,integer,integer)', 'and plan_code=''advanced''',
      'and coalesce(public.v2_apple_session_plan(p_restaurant_id),plan_code::text)=''advanced''', false),
    ('v2_report_rows(uuid,text,date,date,text,integer,integer)', 'and plan_code=''advanced''',
      'and coalesce(public.v2_apple_session_plan(p_restaurant_id),plan_code::text)=''advanced''', false),
    ('v2_followup_report_rows(uuid,text,date,date,text,integer,integer,text)', 'and plan_code=''advanced''',
      'and coalesce(public.v2_apple_session_plan(p_restaurant_id),plan_code::text)=''advanced''', false),
    ('v2_floor_authorize(uuid,text)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_event_authorize(uuid,boolean)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_public_authorize(uuid,text)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_get_schedule_area_notes(uuid,date,date)', 'public.v2_can_read(p_restaurant)',
      '(public.v2_apple_session_plan(p_restaurant) is distinct from ''basic'' and public.v2_can_read(p_restaurant))', false),
    ('v2_set_schedule_area_note(uuid,date,text,text,text)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_set_schedule_area_note(uuid,date,text,text,text)', 'public.v2_can_read(p_restaurant)',
      '(public.v2_apple_session_plan(p_restaurant) is distinct from ''basic'' and public.v2_can_read(p_restaurant))', false),
    ('v2_set_quote_deposit_preference(uuid,text,jsonb)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_schedule_cells(uuid,text,jsonb,jsonb)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_schedule_cells(uuid,text,jsonb,jsonb)', 'public.v2_can_read(p_restaurant)',
      '(not coalesce(public.v2_application_access(p_restaurant) @> ''{"sandbox_session":true,"plan_code":"basic"}''::jsonb,false) and public.v2_can_read(p_restaurant))', false),
    ('v2_save_schedule_catalog(uuid,text,uuid,jsonb,jsonb)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_save_schedule_catalog(uuid,text,uuid,jsonb,jsonb)', 'public.v2_plan_has_schedules(', 'public.v2_operational_has_schedules(', false),
    ('v2_schedule_undo_access(uuid)', 'public.v2_account_billing(', 'public.v2_application_access(', false),
    ('v2_schedule_undo_access(uuid)', 'public.v2_plan_has_schedules(', 'public.v2_operational_has_schedules(', false),
    ('v2_team_authorize(uuid,uuid)', 'public.v2_trial_access_allowed(', 'public.v2_operational_can_read(', false),
    ('v2_team_catalog(uuid,uuid,uuid,text,text,uuid)', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', false),
    ('v2_team_catalog(uuid,uuid,uuid,text,text,uuid)', 'and b.deleted_at is null',
      'and b.deleted_at is null and (public.v2_apple_session_plan(p_context) is null or public.v2_apple_session_plan(r.id) is not null)', false),
    ('v2_team_invite_check(uuid,uuid,text,jsonb)', 'and lower(m.email)=lower(btrim(p_email))',
      'and (public.v2_apple_session_plan(p_context) is null or public.v2_apple_session_plan(r.id) is not null) and lower(m.email)=lower(btrim(p_email))', false),
    ('v2_team_check(uuid,uuid,jsonb,uuid)', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', false),
    ('v2_team_check(uuid,uuid,jsonb,uuid)', 'public.v2_plan_user_limit(', 'public.v2_operational_user_limit(', false),
    ('v2_team_resend(uuid,uuid,uuid,text)', 'public.v2_billing_can_write(', 'public.v2_operational_can_write(', false)
  ) as adapters(signature,old_text,new_text,mandatory) loop
    target:=to_regprocedure('public.'||entry.signature);
    if target is null then
      if entry.mandatory then raise exception 'SQL83: falta el control %',entry.signature; end if;
      continue;
    end if;
    select p.prosrc,pg_get_functiondef(p.oid) into strict src,def from pg_proc p where p.oid=target;
    if strpos(src,entry.new_text)>0 then continue; end if;
    if strpos(src,entry.old_text)=0 or strpos(def,src)=0 then
      raise exception 'SQL83: definición operativa no reconocida, %. Verifique el diagnóstico.',entry.signature;
    end if;
    patched:=replace(src,entry.old_text,entry.new_text);
    execute replace(def,src,patched);
  end loop;
end
$adapters$;

-- El servidor valida la petición de Equipo y emite una autorización para esa operación
-- concreta. La segunda llamada usa el JWT original del usuario. Así, los permisos y
-- triggers existentes ven al usuario y a la sesión reales dentro de la transacción.
create table if not exists public.v2_apple_team_actions (
  action_id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
  owner_id uuid not null,
  session_id uuid not null references auth.sessions(id) on delete cascade,
  action_name text not null,
  args_hash bytea not null,
  expires_at timestamptz not null
);
create index if not exists v2_apple_team_actions_expiry on public.v2_apple_team_actions(expires_at);
alter table public.v2_apple_team_actions enable row level security;
revoke all on public.v2_apple_team_actions from public,anon,authenticated,service_role;

create or replace function public.v2_apple_prepare_team_action(
  p_restaurant uuid,p_owner uuid,p_session uuid,p_action text,p_args jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if auth.role() is distinct from 'service_role' or p_action is null or
     p_action not in ('v2_team_catalog','v2_team_invite_check','v2_team_apply','v2_team_resend','v2_team_toggle_status','v2_team_remove_membership') or
     jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>262144 or
     (p_args->>'p_actor')::uuid is distinct from p_owner or (p_args->>'p_context')::uuid is distinct from p_restaurant
     or not exists(
      select 1 from public.v2_restaurants r join public.v2_apple_sandbox_session_access g
        on g.restaurant_id=coalesce(r.billing_parent_id,r.id)
      where r.id=p_restaurant and g.owner_id=p_owner and g.session_id=p_session
        and g.refresh_before>clock_timestamp()
     ) then raise exception 'TEAM_ACCESS' using errcode='42501'; end if;
  delete from public.v2_apple_team_actions where action_id in (
    select action_id from public.v2_apple_team_actions where expires_at<=statement_timestamp()
    order by expires_at limit 16 for update skip locked);
  insert into public.v2_apple_team_actions(restaurant_id,owner_id,session_id,action_name,args_hash,expires_at)
    values(p_restaurant,p_owner,p_session,p_action,pg_catalog.sha256(pg_catalog.convert_to(p_args::text,'UTF8')),
      clock_timestamp()+interval '45 seconds') returning action_id into result;
  return result;
end $$;

create or replace function public.v2_apple_run_team_action(p_restaurant uuid,p_action_id uuid,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare action text; actor uuid:=auth.uid(); req_session uuid:=nullif(auth.jwt()->>'session_id','')::uuid;
  person uuid:=(p_args->>'p_user')::uuid; workspace_root uuid; previous_hash text;
begin
  if auth.role() is distinct from 'authenticated' or actor is null or req_session is null
     or public.v2_apple_session_plan(p_restaurant) is null or jsonb_typeof(p_args) is distinct from 'object'
     or octet_length(p_args::text)>262144 or (p_args->>'p_actor')::uuid is distinct from actor
     or (p_args->>'p_context')::uuid is distinct from p_restaurant
     then raise exception 'TEAM_ACCESS' using errcode='42501'; end if;
  delete from public.v2_apple_team_actions where action_id=p_action_id and owner_id=actor
    and session_id=req_session and restaurant_id=p_restaurant and expires_at>clock_timestamp()
    and args_hash=pg_catalog.sha256(pg_catalog.convert_to(p_args::text,'UTF8')) returning action_name into action;
  if not found then raise exception 'TEAM_ACCESS' using errcode='42501'; end if;
  if action in ('v2_team_invite_check','v2_team_apply') then
    if jsonb_typeof(p_args->'p_changes') is distinct from 'array' then raise exception 'TEAM_SELECTION'; end if;
    if exists(select 1 from jsonb_array_elements(p_args->'p_changes') x
       where public.v2_apple_session_plan((x->>'id')::uuid) is null)
       then raise exception 'TEAM_ACCESS' using errcode='42501'; end if;
  end if;
  if action in ('v2_team_toggle_status','v2_team_remove_membership') then
    workspace_root:=public.v2_billing_root(p_restaurant);
    perform 1 from public.v2_restaurants where id=workspace_root for update;
    if person is null or actor=person or exists(select 1 from public.v2_restaurants where id=workspace_root and owner_id=person)
       then raise exception 'TEAM_OWNER'; end if;
    perform 1 from public.v2_members m where m.restaurant_id=p_restaurant and m.user_id=person
       and m.role=p_args->>'p_expected_role' and m.status=p_args->>'p_expected_status' for update;
    if not found then raise exception 'TEAM_CHANGED'; end if;
    if p_args->>'p_expected_status'='activo' and p_args->>'p_expected_role' in ('administrador','admin') and
       not exists(select 1 from public.v2_members m where m.restaurant_id=p_restaurant and m.user_id<>person
         and m.status='activo' and m.role in ('administrador','admin')) then raise exception 'TEAM_LAST_ADMIN'; end if;
    if action='v2_team_remove_membership' then
      delete from public.v2_members where restaurant_id=p_restaurant and user_id=person;
      return jsonb_build_object('ok',true);
    end if;
    update public.v2_members set status=case when status='inactivo' then 'activo' else 'inactivo' end
      where restaurant_id=p_restaurant and user_id=person;
    return jsonb_build_object('ok',true,'status',case when p_args->>'p_expected_status'='inactivo' then 'activo' else 'inactivo' end);
  end if;
  case action
    when 'v2_team_catalog' then
      return public.v2_team_catalog(p_restaurant,actor,person,p_args->>'p_search',
        p_args->>'p_after_name',(p_args->>'p_after_id')::uuid);
    when 'v2_team_invite_check' then
      return public.v2_team_invite_check(p_restaurant,actor,p_args->>'p_email',p_args->'p_changes');
    when 'v2_team_apply' then
      return public.v2_team_apply(p_restaurant,actor,person,p_args->>'p_name',p_args->>'p_email',
        p_args->'p_changes',p_args->>'p_mode',p_args->>'p_hash');
    when 'v2_team_resend' then
      workspace_root:=public.v2_billing_root(p_restaurant);
      perform 1 from public.v2_restaurants where id=workspace_root for update;
      select m.invite_token_hash into previous_hash from public.v2_members m
        where m.restaurant_id=p_restaurant and m.user_id=person and m.status='invitado';
      -- The original resend rotates all matching branch invitations in the same company.
      if exists(select 1 from public.v2_members m join public.v2_restaurants r on r.id=m.restaurant_id
         where m.user_id=person and m.invite_token_hash=previous_hash and m.status='invitado'
         and (r.id=workspace_root or r.billing_parent_id=workspace_root) and public.v2_apple_session_plan(r.id) is null)
         then raise exception 'TEAM_ACCESS' using errcode='42501'; end if;
      return public.v2_team_resend(p_restaurant,actor,person,p_args->>'p_hash');
    else raise exception 'TEAM_ACCESS' using errcode='42501';
  end case;
end $$;

revoke all on function public.v2_apple_prepare_team_action(uuid,uuid,uuid,text,jsonb),
  public.v2_apple_run_team_action(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_prepare_team_action(uuid,uuid,uuid,text,jsonb) to service_role;
grant execute on function public.v2_apple_run_team_action(uuid,uuid,jsonb) to authenticated;

-- Fin de los adaptadores operativos y de Equipo.

-- The branch list is the normal UI entry point for already assigned locations.
-- Only an authorized principal session may see its signed Sandbox package capacity.
create or replace function public.v2_operational_branch_enabled(p_restaurant uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.v2_apple_session_plan(p_restaurant) is not null or public.v2_branch_enabled(p_restaurant);
$$;
create or replace function public.v2_operational_branch_capacity(p_root uuid) returns integer
language sql stable security definer set search_path='' as $$
 select coalesce(p.seats,public.v2_branch_capacity(p_root)) from public.v2_apple_sandbox_product(
   (public.v2_apple_session_grant(p_root)).product_id) p;
$$;
revoke all on function public.v2_operational_branch_enabled(uuid),public.v2_operational_branch_capacity(uuid)
 from public,anon,authenticated,service_role;
do $branch_list$
declare fn regprocedure:=to_regprocedure('public.v2_branch_list(uuid,text,text,uuid,boolean)'); src text; def text; ready text;
begin
 if fn is null then return; end if;
 select prosrc, pg_get_functiondef(oid) into strict src,def from pg_proc where oid=fn;
 if strpos(src,'public.v2_operational_branch_enabled(')>0 and strpos(src,'public.v2_operational_branch_capacity(')>0 then return; end if;
 if strpos(src,'public.v2_branch_enabled(')=0 or strpos(src,'public.v2_branch_capacity(')=0 or strpos(def,src)=0 then
  raise exception 'Unrecognized installed branch list definition'; end if;
 ready:=replace(replace(src,'public.v2_branch_enabled(','public.v2_operational_branch_enabled('),'public.v2_branch_capacity(','public.v2_operational_branch_capacity(');
 execute replace(def,src,ready);
end $branch_list$;

-- A sandbox copy job always remains attached to its originating session, store
-- original and company; the service-only worker cannot mint a user's lease.
create table if not exists public.v2_apple_branch_copy_scope (
 job_id uuid primary key references public.v2_branch_jobs(id) on delete cascade,
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, session_id uuid not null, original_id text not null
);
alter table public.v2_apple_branch_copy_scope enable row level security;
revoke all on public.v2_apple_branch_copy_scope from public,anon,authenticated,service_role;

create or replace function public.v2_apple_branch_worker_allowed(p_job uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare scope public.v2_apple_branch_copy_scope; j public.v2_branch_jobs; g public.v2_apple_sandbox_session_access; seats integer;
begin
 select * into scope from public.v2_apple_branch_copy_scope where job_id=p_job;
 if scope.job_id is null then return true; end if;
 select * into j from public.v2_branch_jobs where id=p_job and root_id=scope.restaurant_id;
 if j.id is null then return false; end if;
 g:=public.v2_apple_session_scope(j.root_id,scope.owner_id,scope.session_id);
 if g.original_id is distinct from scope.original_id or g.restaurant_id is null then return false; end if;
 if j.source_id is not null and (public.v2_apple_session_scope(j.source_id,scope.owner_id,scope.session_id)).restaurant_id is distinct from j.root_id then return false; end if;
 select product.seats into seats from public.v2_apple_sandbox_product(g.product_id) product;
 return exists(select 1 from public.v2_branches b join public.v2_restaurants r on r.id=b.restaurant_id
  where b.root_id=j.root_id and b.restaurant_id=j.target_id and r.billing_parent_id=j.root_id
   and b.status='preparing' and b.deleted_at is null and b.slot<=seats);
end;
$$;
revoke all on function public.v2_apple_branch_worker_allowed(uuid) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_branch_worker_allowed(uuid) to service_role;

-- The branch constructor already implements locking, idempotence, scoped source
-- lookups, membership creation, safe copy options and audit. Reuse that actual
-- installed body, passing only the seat count authorized by the wrapper below.
do $branch_create$
declare fn regprocedure:=to_regprocedure('public.v2_branch_create(uuid,uuid,uuid,text,uuid,jsonb)'); src text;
        step regprocedure:=to_regprocedure('public.v2_branch_copy_step(uuid)'); old_test constant text:='if not public.v2_billing_can_write(j.root_id) then';
        new_test constant text:='if not (case when exists(select 1 from public.v2_apple_branch_copy_scope where job_id=j.id) then public.v2_apple_branch_worker_allowed(j.id) else public.v2_billing_can_write(j.root_id) end) then'; def text;
begin
 if fn is null or step is null then raise exception 'Required branch functions are missing'; end if;
 select prosrc into strict src from pg_proc where oid=fn;
 if strpos(src,'root.plan_code<>''advanced''')=0 or strpos(src,'not public.v2_billing_can_write(p_root)')=0
 or strpos(src,'public.v2_branch_capacity(p_root)')=0 or strpos(src,'not public.v2_branch_enabled(source.id)')=0
 or strpos(src,'from public.v2_restaurants where id=p_source and (id=p_root or billing_parent_id=p_root)')=0
 then raise exception 'Unrecognized branch creation rules'; end if;
 src:=replace(src,'root.plan_code<>''advanced''','p_capacity <= 1');
 src:=replace(src,'not public.v2_billing_can_write(p_root)','p_capacity not between 2 and 95');
 src:=replace(src,'public.v2_branch_capacity(p_root)','p_capacity');
 src:=replace(src,'not public.v2_branch_enabled(source.id)','source.id <> p_source');
 execute format('create or replace function public.v2_apple_new_branch_internal(p_root uuid,p_user uuid,p_request uuid,p_name text,p_source uuid,p_options jsonb,p_capacity integer) returns uuid language plpgsql security definer set search_path='''' as %L',src);
 select prosrc,pg_get_functiondef(oid) into strict src,def from pg_proc where oid=step;
 if strpos(src,new_test)>0 then return; end if;
 if strpos(src,old_test)=0 or strpos(def,src)=0 then raise exception 'Unrecognized branch copy rules'; end if;
 execute replace(def,src,replace(src,old_test,new_test));
end $branch_create$;
revoke all on function public.v2_apple_new_branch_internal(uuid,uuid,uuid,text,uuid,jsonb,integer) from public,anon,authenticated,service_role;

create or replace function public.v2_apple_create_branch(
 p_root uuid,p_user uuid,p_session uuid,p_request uuid,p_name text,p_source uuid,p_options jsonb)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare g public.v2_apple_sandbox_session_access; src public.v2_apple_sandbox_session_access; item record;
        destination uuid; existing public.v2_branch_jobs; bound public.v2_apple_branch_copy_scope;
begin
 perform 1 from public.v2_restaurants where id=p_root and owner_id=p_user and billing_parent_id is null for update;
 if not found then raise exception 'BRANCH_ACCESS'; end if;
 g:=public.v2_apple_session_scope(p_root,p_user,p_session);
 if g.restaurant_id is distinct from p_root or g.restaurant_id is null then raise exception 'BRANCH_ACCESS'; end if;
 select * into item from public.v2_apple_sandbox_product(g.product_id);
 if item.plan is distinct from 'advanced' or item.seats not between 2 and 95 then raise exception 'BRANCH_INPUT_OR_PLAN'; end if;
 if p_source is not null then
  src:=public.v2_apple_session_scope(p_source,p_user,p_session);
  if src.restaurant_id is distinct from p_root then raise exception 'BRANCH_SOURCE'; end if;
 end if;
 select * into existing from public.v2_branch_jobs where id=p_request;
 if existing.id is not null then
  select * into bound from public.v2_apple_branch_copy_scope where job_id=p_request;
  if bound.job_id is null or existing.root_id is distinct from p_root or bound.owner_id is distinct from p_user or bound.session_id is distinct from p_session
    or bound.original_id is distinct from g.original_id then raise exception 'BRANCH_ACCESS'; end if;
  return existing.target_id;
 end if;
 destination:=public.v2_apple_new_branch_internal(p_root,p_user,p_request,p_name,p_source,p_options,item.seats);
 insert into public.v2_apple_branch_copy_scope(job_id,restaurant_id,owner_id,session_id,original_id)
 values(p_request,p_root,p_user,p_session,g.original_id);
 return destination;
end;
$$;
revoke all on function public.v2_apple_create_branch(uuid,uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_create_branch(uuid,uuid,uuid,uuid,text,uuid,jsonb) to service_role;

create or replace function public.v2_apple_restore_branch(p_root uuid,p_user uuid,p_session uuid,p_branch uuid)
returns void language plpgsql volatile security definer set search_path='' as $$
declare g public.v2_apple_sandbox_session_access; item record; current_branch public.v2_branches; source_job public.v2_branch_jobs; seat integer;
begin
 perform 1 from public.v2_restaurants where id=p_root and owner_id=p_user and billing_parent_id is null for update;
 if not found then raise exception 'BRANCH_ACCESS'; end if;
 g:=public.v2_apple_session_scope(p_root,p_user,p_session);
 if g.restaurant_id is distinct from p_root or g.restaurant_id is null then raise exception 'BRANCH_ACCESS'; end if;
 select * into item from public.v2_apple_sandbox_product(g.product_id);
 if item.plan is distinct from 'advanced' or item.seats not between 2 and 95 then raise exception 'BRANCH_INPUT_OR_PLAN'; end if;
 select b.* into current_branch from public.v2_branches b join public.v2_restaurants r on r.id=b.restaurant_id and r.billing_parent_id=p_root
 where b.root_id=p_root and b.restaurant_id=p_branch and b.deleted_at is null for update of b;
 if current_branch.restaurant_id is null or not exists(select 1 from public.v2_members where user_id=p_user and restaurant_id=p_branch and status='activo' and role in ('administrador','admin')) then raise exception 'BRANCH_ACCESS'; end if;
 if current_branch.status<>'archived' then return; end if;
 select s into seat from generate_series(2,item.seats) s where not exists(select 1 from public.v2_branches where root_id=p_root and slot=s) order by s limit 1;
 if seat is null then raise exception 'BRANCH_CAPACITY'; end if;
 select * into source_job from public.v2_branch_jobs where target_id=p_branch and root_id=p_root and status<>'done' for update;
 if source_job.id is not null then
  if source_job.source_id is not null and (public.v2_apple_session_scope(source_job.source_id,p_user,p_session)).restaurant_id is distinct from p_root
   then raise exception 'BRANCH_SOURCE'; end if;
  insert into public.v2_apple_branch_copy_scope as scope(job_id,restaurant_id,owner_id,session_id,original_id)
  values(source_job.id,p_root,p_user,p_session,g.original_id)
  on conflict(job_id) do update set owner_id=excluded.owner_id,session_id=excluded.session_id,original_id=excluded.original_id
  where scope.restaurant_id=excluded.restaurant_id;
  if not found then raise exception 'BRANCH_ACCESS'; end if;
  update public.v2_branch_jobs set status='pending',retry_after=now(),updated_at=now() where id=source_job.id;
 end if;
 update public.v2_branches set slot=seat,status=case when source_job.id is null then 'active' else 'preparing' end,updated_at=now()
 where restaurant_id=p_branch and root_id=p_root;
 insert into public.v2_branch_audit(root_id,branch_id,actor_id,action) values(p_root,p_branch,p_user,'restored');
end;
$$;
revoke all on function public.v2_apple_restore_branch(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_restore_branch(uuid,uuid,uuid,uuid) to service_role;

-- El asistente mantiene su límite único por restaurante y mes. Una sesión Sandbox
-- autorizada reserva bajo su propio JWT y la función comercial conserva sus permisos.
do $application_ai$
declare
  original regprocedure := to_regprocedure('public.v2_ai_quota(uuid,uuid,uuid)');
  definition text;
  old_check constant text := 'or not public.v2_billing_can_write(p_restaurant)';
  new_check constant text := 'or auth.uid() is distinct from p_user or public.v2_apple_session_plan(p_restaurant) is null';
begin
  if original is null then return; end if;
  definition := pg_get_functiondef(original);
  if not starts_with(definition, 'CREATE OR REPLACE FUNCTION public.v2_ai_quota(')
     or position(old_check in definition) = 0
     or position(old_check in substring(definition from position(old_check in definition) + length(old_check))) > 0
     or has_function_privilege('anon', original, 'execute')
     or has_function_privilege('authenticated', original, 'execute') then
    raise exception 'No se reconoció la autorización de la cuota del asistente. Revise la función instalada.';
  end if;
  definition := regexp_replace(definition, '^CREATE OR REPLACE FUNCTION public\.v2_ai_quota\(',
    'CREATE OR REPLACE FUNCTION public.v2_application_ai_quota(');
  execute replace(definition, old_check, new_check);
  revoke all on function public.v2_application_ai_quota(uuid,uuid,uuid) from public,anon,authenticated,service_role;
  grant execute on function public.v2_application_ai_quota(uuid,uuid,uuid) to authenticated;
end;
$application_ai$;

notify pgrst,'reload schema';
commit;
