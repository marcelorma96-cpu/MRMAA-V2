-- Primer pago de Google Play. Instalar después de 78.
-- La instalación crea una función. Solo prepara intentos nuevos, desde el propietario.
begin;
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
commit;
