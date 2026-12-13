-- Original functions from SQL 25, preserved for the isolated integration database.
create or replace function public.v2_pin_billing_provider(p_restaurant uuid,p_provider text,p_mode text,p_lease uuid)
returns text language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; s public.v2_billing_state; a public.v2_payment_accounts;
begin
 if p_provider is null or p_provider!~ '^[a-z][a-z0-9_]{1,39}$' or p_mode is null or p_mode not in ('test','live') then raise exception 'Proveedor no válido'; end if;
 select * into s from public.v2_billing_state where restaurant_id=p_restaurant for update;
 if s.lease_token is distinct from p_lease or s.lease_until is null or s.lease_until<=now() then raise exception 'Operación de pago vencida'; end if;
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if r.id is null or public.v2_billing_exempt(r.id) or r.access_status='deleted' then raise exception 'Cuenta no disponible para cobros'; end if;
 insert into public.v2_payment_accounts(restaurant_id,provider,mode,owner_id,plan_code,billing_cycle)
 values(r.id,p_provider,p_mode,r.owner_id,r.plan_code,r.billing_cycle) on conflict do nothing;
 select * into a from public.v2_payment_accounts where restaurant_id=r.id for update;
 if a.provider is distinct from p_provider or a.mode is distinct from p_mode then raise exception 'El proveedor de esta cuenta requiere una migración explícita'; end if;
 return a.provider;
end;
$$;
revoke all on function public.v2_pin_billing_provider(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.v2_pin_billing_provider(uuid,text,text,uuid) to service_role;

create or replace function public.v2_apply_payment_event(
 p_restaurant uuid,p_provider text,p_mode text,p_customer text,p_subscription text,
 p_receipt text,p_updated timestamptz,p_lease uuid,p_status text,p_paid_until timestamptz,
 p_cancel_at_end boolean default false,p_ended_at timestamptz default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts; s public.v2_billing_state; seats integer; receipt text;
begin
 select * into s from public.v2_billing_state where restaurant_id=p_restaurant for update;
 if s.lease_token is distinct from p_lease or s.lease_until is null or s.lease_until<=now() then raise exception 'Operación de pago vencida'; end if;
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 select * into a from public.v2_payment_accounts where restaurant_id=p_restaurant for update;
 if r.id is null or a.restaurant_id is null or a.owner_id is distinct from r.owner_id
  or a.provider is distinct from p_provider or a.mode is distinct from p_mode
  or a.external_customer_id is null or a.external_subscription_id is null
  or a.external_customer_id is distinct from p_customer or a.external_subscription_id is distinct from p_subscription
  or public.v2_billing_exempt(r.id) then raise exception 'Referencia de pago no válida'; end if;
 if p_status is null or p_status not in ('active','past_due','cancelled')
  or p_receipt is null or p_receipt!~ '^[a-f0-9]{64}$' or p_updated is null or p_updated>now()+interval '5 minutes'
  or (p_status='active' and (p_paid_until is null or p_paid_until<=now())) then raise exception 'Estado de cobro no válido'; end if;
 if a.provider_updated_at is not null and p_updated<a.provider_updated_at then return false; end if;
 if p_status='active' then
  select count(*) into seats from public.v2_members where restaurant_id=r.id and status in ('activo','invitado');
  if seats > coalesce((select max_members from public.v2_plan_limits where plan_code=a.plan_code),0) then raise exception 'El plan no admite los usuarios actuales'; end if;
 end if;
 receipt:='provider_'||p_provider||'_'||p_mode||'_'||p_receipt;
 insert into public.v2_billing_events(event_id,restaurant_id,event_created)
 values(receipt,r.id,(extract(epoch from p_updated)*1000)::bigint) on conflict do nothing;
 if not found then return false; end if;
 update public.v2_restaurants set
  plan_code=case when p_status='active' then a.plan_code else plan_code end,
  billing_cycle=case when p_status='active' then a.billing_cycle else billing_cycle end,
  subscription_status=p_status,
  access_status=case when access_status in ('suspended','deleted') then access_status
    when p_status='active' then 'active' when trial_ends_at>now() then 'trialing' when p_status='past_due' then 'past_due' else 'cancelled' end,
  billing_current_period_end=case when p_status='active' then p_paid_until when p_status='cancelled' then least(billing_current_period_end,coalesce(p_ended_at,now())) else billing_current_period_end end,
  grace_ends_at=case when p_status='past_due' and billing_current_period_end is not null then billing_current_period_end+interval '5 days' else null end,
  billing_cancel_at_period_end=coalesce(p_cancel_at_end,false),
  export_until=case when p_status='active' then null else export_until end,
  deletion_scheduled_at=case when p_status='active' then null else deletion_scheduled_at end,
  restricted_at=case when p_status='active' then null else restricted_at end,
  billing_enforcement_enabled=true where id=r.id;
 update public.v2_payment_accounts set provider_updated_at=p_updated where restaurant_id=r.id;
 return true;
end;
$$;
revoke all on function public.v2_apply_payment_event(uuid,text,text,text,text,text,timestamptz,uuid,text,timestamptz,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.v2_apply_payment_event(uuid,text,text,text,text,text,timestamptz,uuid,text,timestamptz,boolean,timestamptz) to service_role;

CREATE OR REPLACE FUNCTION public.v2_lemon_apply(p_event text, p_updated timestamp with time zone, p_attempt uuid, p_lease uuid, p_store text, p_variant text, p_customer text, p_subscription text, p_order text, p_status text, p_paid_until timestamp with time zone, p_cancel_at_end boolean, p_ended_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a public.v2_lemon_checkouts%rowtype; r public.v2_restaurants%rowtype; s public.v2_billing_state%rowtype; old_created timestamptz;
begin
 select * into a from public.v2_lemon_checkouts where id=p_attempt;
 if a.id is null then raise exception 'Referencia de pago no válida'; end if;
 select * into s from public.v2_billing_state where restaurant_id=a.restaurant_id for update;
 if s.lease_token is distinct from p_lease or s.lease_until is null or s.lease_until<=now() then raise exception 'Operación de pago vencida'; end if;
 select * into r from public.v2_restaurants where id=a.restaurant_id for update;
 if r.id is null or a.owner_id<>r.owner_id or a.store_id is distinct from p_store or a.variant_id is distinct from p_variant
  or p_subscription is null or p_customer is null or p_updated is null
  or (a.subscription_id is not null and a.subscription_id<>p_subscription)
  or (a.customer_id is not null and a.customer_id<>p_customer)
  or (a.order_id is not null and a.order_id is distinct from p_order) then raise exception 'Referencia de pago no válida'; end if;
 if p_status is null or p_status not in ('active','past_due','cancelled')
  or p_event is null or p_event !~ '^lemon_test_[a-f0-9]{64}$'
  or (p_status='active' and (p_paid_until is null or p_paid_until<=now())) then raise exception 'Estado de cobro no válido'; end if;
 if r.lemon_subscription_id is not null and r.lemon_subscription_id<>p_subscription then
  select created_at into old_created from public.v2_lemon_checkouts where subscription_id=r.lemon_subscription_id;
  -- Delayed events from an older subscription must never replace its successor.
  if old_created is not null and a.created_at<=old_created then return false; end if;
  if r.subscription_status<>'cancelled' or r.billing_current_period_end>now() then raise exception 'Suscripción adicional requiere revisión'; end if;
 end if;
 if r.lemon_subscription_id=p_subscription and p_updated<r.lemon_updated_at then return false; end if;
 perform public.v2_pin_billing_provider(r.id,'lemon_squeezy',case when p_event like 'lemon_live_%' then 'live' else 'test' end,p_lease);
 insert into public.v2_billing_events(event_id,restaurant_id,event_created)
 values(p_event,r.id,(extract(epoch from p_updated)*1000)::bigint) on conflict do nothing;
 if not found then return false; end if;
 update public.v2_lemon_checkouts set subscription_id=p_subscription,customer_id=p_customer,order_id=p_order where id=p_attempt;
 update public.v2_restaurants set
  lemon_subscription_id=p_subscription,lemon_customer_id=p_customer,lemon_updated_at=p_updated,
  plan_code=case when p_status='active' then a.plan_code else plan_code end,
  billing_cycle=case when p_status='active' then a.billing_cycle else billing_cycle end,
  subscription_status=p_status,
  access_status=case when access_status in ('suspended','deleted') then access_status
   when p_status='active' then 'active' when trial_ends_at>now() then 'trialing'
   when p_status='past_due' then 'past_due' else 'cancelled' end,
  billing_current_period_end=case when p_status='active' then p_paid_until
   when p_status='cancelled' then least(billing_current_period_end,coalesce(p_ended_at,now())) else billing_current_period_end end,
  grace_ends_at=case when p_status='past_due' and billing_current_period_end is not null then billing_current_period_end+interval '5 days' else null end,
  billing_cancel_at_period_end=p_cancel_at_end,
  export_until=case when p_status='active' then null else export_until end,
  deletion_scheduled_at=case when p_status='active' then null else deletion_scheduled_at end,
  restricted_at=case when p_status='active' then null else restricted_at end,
  billing_enforcement_enabled=true
 where id=r.id;
 update public.v2_payment_accounts set external_customer_id=p_customer,external_subscription_id=p_subscription,
  owner_id=r.owner_id,plan_code=a.plan_code,billing_cycle=a.billing_cycle,provider_updated_at=p_updated where restaurant_id=r.id;
 return true;
end $function$
;
