-- UnoMesa: aviso al propietario si Apple confirma una compra real después de descartar un intento.
begin;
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
commit;
