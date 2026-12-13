-- Recuperar un intento Apple sin suscripción vinculada, después del SQL 78.
-- La instalación sólo crea objetos. Las recuperaciones posteriores requieren confirmación individual.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $$
begin
 if to_regprocedure('public.v2_billing_source_releasable(public.v2_restaurants,public.v2_payment_accounts)') is null then
  raise exception 'Se requiere la migración 78.';
 end if;
end $$;

create table if not exists public.v2_apple_checkout_abandonments (
 challenge uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, epoch timestamptz not null, checkout_snapshot jsonb not null,
 requested_at timestamptz not null, completed_at timestamptz, evidence text,
 check ((completed_at is null and evidence is null) or
   (completed_at is not null and evidence is not null and evidence in ('store_restore','owner_checked_history')))
);
create unique index if not exists v2_apple_checkout_abandonments_open
 on public.v2_apple_checkout_abandonments(restaurant_id) where completed_at is null;
alter table public.v2_apple_checkout_abandonments enable row level security;
revoke all on public.v2_apple_checkout_abandonments from public,anon,authenticated,service_role;

create or replace function public.v2_apple_abandon_checkout(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_challenge uuid default null,p_evidence text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r public.v2_restaurants;
 a public.v2_payment_accounts;
 request public.v2_apple_checkout_abandonments;
 frozen jsonb;
 attempts jsonb;
 token uuid;
 stamp timestamptz;
begin
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if not found or p_owner is null or r.owner_id is distinct from p_owner or r.billing_parent_id is not null or
   r.access_status in ('suspended','deleted') or public.v2_billing_exempt(r.id) is not false then raise exception 'STORE_ACCESS'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=r.id and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 if p_challenge is not null then
  if p_evidence is null or p_evidence not in ('store_restore','owner_checked_history') then raise exception 'BILLING_RECOVERY_CONFIRM'; end if;
  select * into request from public.v2_apple_checkout_abandonments
    where restaurant_id=r.id and owner_id=p_owner and challenge=p_challenge for update;
  if not found then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
  -- Replaying a completed confirmation returns its result without touching a later purchase.
  if request.completed_at is not null then return jsonb_build_object('released',true); end if;
  if request.requested_at+interval '10 minutes'<=clock_timestamp() then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 elsif p_evidence is not null then raise exception 'BILLING_RECOVERY_CONFIRM';
 end if;

 select * into a from public.v2_payment_accounts where restaurant_id=r.id for update;
 if not found or a.owner_id is distinct from p_owner or a.provider is distinct from 'apple' or a.mode is distinct from 'live'
   or a.external_subscription_id is not null or a.switch_started_at is null or a.switch_attempt is null
   or r.stripe_subscription_id is not null or r.lemon_subscription_id is not null or r.subscription_status is distinct from 'cancelled'
   or r.billing_current_period_end>now() or r.grace_ends_at>now()
   or not exists(select 1 from public.v2_billing_source_history h where h.restaurant_id=r.id and h.owner_id=p_owner
     and h.external_subscription_id is not null and h.retired_at<=a.switch_started_at)
  then raise exception 'BILLING_RECOVERY_CHANGED'; end if;

 -- A supplied identity, device report or owner statement can never override recorded payment evidence.
 if a.switch_pending_at is not null
   or exists(select 1 from public.v2_mobile_handoff_attempts t where t.restaurant_id=r.id and t.epoch=a.switch_started_at
       and t.resolved_at is null and (t.armed_at is not null or t.attempt=a.switch_attempt)
       and (t.pending_at is not null or t.provider<>'apple' or t.owner_id<>p_owner))
   or exists(select 1 from public.v2_billing_state s where s.restaurant_id=r.id and s.pending_plan_change is not null)
   or exists(select 1 from public.v2_store_purchases p where p.restaurant_id=r.id and p.mode='live'
       and (p.is_ended is not true or p.verified_until>now()))
   or exists(select 1 from public.v2_mobile_handoff_proofs p where p.restaurant_id=r.id and p.epoch=a.switch_started_at)
   or exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=r.id and c.subscription_id is null and c.expires_at>now())
   or exists(select 1 from public.v2_apple_checkout_intents i where i.restaurant_id=r.id and i.released_at is null and i.expires_at>now()
       and (i.owner_id<>p_owner or i.attempt<>a.switch_attempt))
  then raise exception 'BILLING_RECOVERY_PENDING'; end if;

 if exists(select 1 from public.v2_apple_sandbox_accounts s where s.restaurant_id=r.id
       and (s.is_ended is not true or s.verified_until>now())) then raise exception 'BILLING_RECOVERY_SANDBOX'; end if;
 select account_token into token from public.v2_store_identity where restaurant_id=r.id;
 if token is null or not exists(select 1 from public.v2_mobile_handoff_attempts t where t.restaurant_id=r.id
      and t.epoch=a.switch_started_at and t.provider='apple' and t.owner_id=p_owner and t.armed_at is not null and t.resolved_at is null)
  then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 -- Only armed attempts and the current prepared nonce can still reach a store (SQL 78).
 -- These predicates match the partial armed-attempt index and the attempt primary key.
 select jsonb_agg(to_jsonb(t) order by t.attempt) into attempts from public.v2_mobile_handoff_attempts t
   where t.restaurant_id=r.id and t.epoch=a.switch_started_at and t.resolved_at is null
     and (t.armed_at is not null or t.attempt=a.switch_attempt);
 frozen:=jsonb_build_object('accountToken',token,'epoch',a.switch_started_at,'latest',a.switch_attempt,'attempts',attempts);
 stamp:=clock_timestamp();
 if p_challenge is null then
  -- Replace an unused challenge, but preserve completed confirmations and their exact attempt snapshots.
  insert into public.v2_apple_checkout_abandonments as c(restaurant_id,owner_id,epoch,checkout_snapshot,requested_at)
  values(r.id,p_owner,a.switch_started_at,frozen,stamp)
  on conflict(restaurant_id) where completed_at is null do update
    set challenge=excluded.challenge,owner_id=excluded.owner_id,epoch=excluded.epoch,
      checkout_snapshot=excluded.checkout_snapshot,requested_at=excluded.requested_at
  returning * into request;
  return jsonb_build_object('challenge',request.challenge,'accountToken',token);
 end if;
 if request.epoch is distinct from a.switch_started_at or request.checkout_snapshot is distinct from frozen
  then raise exception 'BILLING_RECOVERY_CHANGED'; end if;
 update public.v2_mobile_handoff_attempts set resolved_at=stamp where restaurant_id=r.id and epoch=a.switch_started_at
   and owner_id=p_owner and provider='apple' and resolved_at is null and (armed_at is not null or attempt=a.switch_attempt);
 perform public.v2_apple_release_intent(r.id,p_owner,p_lease,a.switch_attempt);
 update public.v2_payment_accounts set switch_released_at=stamp where restaurant_id=r.id;
 -- Re-use the same commercial guard that every subsequent change of provider must pass.
 if public.v2_billing_source_releasable(r,(select pa from public.v2_payment_accounts pa where restaurant_id=r.id)) is not true
  then raise exception 'BILLING_RECOVERY_PENDING'; end if;
 update public.v2_apple_checkout_abandonments set completed_at=stamp,evidence=p_evidence where challenge=p_challenge;
 return jsonb_build_object('released',true);
end $$;
revoke all on function public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
