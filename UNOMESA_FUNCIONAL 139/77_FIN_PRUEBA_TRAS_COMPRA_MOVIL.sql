-- Tras una compra móvil real, el período de pago determina hasta cuándo se puede editar.
-- Conserva las fechas históricas de la prueba. La instalación solo redefine funciones.
begin;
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

commit;
