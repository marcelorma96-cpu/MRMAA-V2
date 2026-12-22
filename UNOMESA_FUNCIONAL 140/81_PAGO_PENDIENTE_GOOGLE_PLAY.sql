-- Asocia la referencia verificada por Google con su intento de pago pendiente.
-- La instalación solamente crea objetos. Aplicar después de 79.
begin;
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
commit;
