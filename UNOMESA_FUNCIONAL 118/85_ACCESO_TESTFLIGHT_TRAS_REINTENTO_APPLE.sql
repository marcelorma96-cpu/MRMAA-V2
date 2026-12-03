-- UnoMesa. Acceso de la sesión TestFlight después de reanudar una compra Apple.
-- El permiso operativo requiere el comprobante Sandbox vigente del titular.
-- El cambio de proveedor sigue sujeto a todos los intentos comerciales pendientes.
-- La instalación reemplaza una función y conserva las filas existentes.
begin;
set local lock_timeout='5s';
set local statement_timeout='45s';
do $required$
begin
 if to_regprocedure('public.v2_apple_session_source(public.v2_restaurants)') is null then
  raise exception 'Se requiere la migración 83 de acceso de sesión Apple.';
 end if;
end;
$required$;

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
 and (a.switch_started_at is null or exists (
   select 1 from public.v2_mobile_handoff_attempts t
    where t.restaurant_id=r.id and t.owner_id=r.owner_id and t.provider='apple'
      and t.epoch=a.switch_started_at and t.attempt=a.switch_attempt
 )) then return 'apple'; end if;
 if a.provider in ('apple','lemon_squeezy','google_play') and public.v2_billing_source_releasable(r,a) is true then
  return case when a.provider='apple' then 'apple' else 'released' end;
 end if;
 return null;
end;
$$;
revoke all on function public.v2_apple_session_source(public.v2_restaurants) from public, anon, authenticated, service_role;

notify pgrst,'reload schema';
commit;
