-- UnoMesa 113. Requiere el esquema de gestión de proveedor original (86).
-- Instalación aditiva. No mueve cuentas ni selecciona el proveedor de ventas nuevas.
begin;
set local lock_timeout='5s';

create table if not exists public.v2_stripe_checkouts(
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
 owner_id uuid not null, mode text not null check(mode in ('test','live')),
 state text not null default 'opening' check(state in ('opening','open','processing','active','past_due','cancelled','expired')),
 price_id text not null check(price_id ~ '^price_[A-Za-z0-9]+$'),
 quantity integer not null check(quantity between 1 and 10000),
 language text not null check(language in ('es','en')),
 session_id text unique, customer_id text, subscription_id text unique,
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '2 hours',
 updated_at timestamptz not null default now()
);
create unique index if not exists v2_stripe_one_current on public.v2_stripe_checkouts(restaurant_id)
 where state not in ('cancelled','expired');
create index if not exists v2_stripe_latest on public.v2_stripe_checkouts(restaurant_id,created_at desc);
alter table public.v2_stripe_checkouts enable row level security;
revoke all on public.v2_stripe_checkouts from public,anon,authenticated,service_role;
grant select on public.v2_stripe_checkouts to service_role;

-- A durable attempt is allocated before the first provider write. Existing Apple
-- and original-provider triggers still run on the payment account insert.
create or replace function public.v2_stripe_begin(p_restaurant uuid,p_owner uuid,p_lease uuid,p_mode text,
 p_plan text,p_cycle text,p_price text,p_quantity integer,p_language text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts; c public.v2_stripe_checkouts;
begin
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease
  and lease_until>now() and pending_plan_change is null for update;
 if not found then raise exception 'STRIPE_LOCK'; end if;
 select * into r from public.v2_restaurants where id=p_restaurant for update;
 if not found or r.owner_id is distinct from p_owner or p_owner is null or r.billing_parent_id is not null
  or r.access_status in ('suspended','deleted') or public.v2_billing_exempt_single(r.id) is not false
  or r.lemon_subscription_id is not null or r.stripe_subscription_id is not null
  or r.subscription_status in ('active','past_due') or r.billing_current_period_end>now() or r.grace_ends_at>now()
  or coalesce(public.v2_management_provider(r.id),'stripe')<>'stripe'
  or exists(select 1 from public.v2_store_purchases p where p.restaurant_id=r.id and p.mode='live')
  or exists(select 1 from public.v2_apple_checkout_intents i where i.restaurant_id=r.id and i.released_at is null
      and public.v2_apple_intent_deadline(i)>now())
  or exists(select 1 from public.v2_mobile_handoff_attempts h where h.restaurant_id=r.id and h.armed_at is not null and h.resolved_at is null)
 then raise exception 'STRIPE_OWNER_OR_ORIGIN'; end if;
 if (p_quantity>1 and (p_plan<>'advanced' or p_cycle<>'month'))
  or (select count(*) from public.v2_branches where root_id=r.id and status<>'archived')>=p_quantity
  or (select count(*) from public.v2_members where restaurant_id=r.id and status in ('activo','invitado'))>
       coalesce((select max_members from public.v2_plan_limits where plan_code=p_plan),0)
 then raise exception 'STRIPE_CAPACITY'; end if;
 insert into public.v2_payment_accounts(restaurant_id,owner_id,provider,mode,plan_code,billing_cycle)
 values(r.id,p_owner,'stripe',p_mode,p_plan,p_cycle) on conflict(restaurant_id) do nothing;
 select * into strict a from public.v2_payment_accounts where restaurant_id=r.id for update;
 if a.provider<>'stripe' or a.mode<>p_mode or a.owner_id<>p_owner or a.switch_started_at is not null
  or (a.external_subscription_id is not null and not exists(select 1 from public.v2_stripe_checkouts x
    where x.restaurant_id=r.id and x.owner_id=p_owner and x.subscription_id=a.external_subscription_id
    and x.customer_id=a.external_customer_id and x.state='cancelled' and x.mode=p_mode))
 then raise exception 'STRIPE_ACCOUNT'; end if;
 insert into public.v2_stripe_checkouts(restaurant_id,owner_id,mode,price_id,quantity,language,customer_id)
 values(r.id,p_owner,p_mode,p_price,p_quantity,p_language,a.external_customer_id) returning * into c;
 return to_jsonb(c);
end $$;

-- Only a server-verified Stripe snapshot may reach this RPC. The caller holds the
-- same lease from before its API read. Bind, receipt, access and capacity commit together.
create or replace function public.v2_stripe_apply(p_id uuid,p_lease uuid,p_session text,p_state text,
 p_customer text,p_subscription text,p_plan text,p_cycle text,p_price text,p_quantity integer,
 p_paid_until timestamptz,p_cancel boolean,p_ended timestamptz,p_receipt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.v2_restaurants; s public.v2_billing_state; a public.v2_payment_accounts; c public.v2_stripe_checkouts;
 rid uuid; changed boolean; target timestamptz;
begin
 select restaurant_id into strict rid from public.v2_stripe_checkouts where id=p_id;
 select * into strict s from public.v2_billing_state where restaurant_id=rid and lease_token=p_lease and lease_until>now() for update;
 select * into strict r from public.v2_restaurants where id=rid for update;
 select * into strict a from public.v2_payment_accounts where restaurant_id=rid for update;
 select * into strict c from public.v2_stripe_checkouts where id=p_id for update;
 if a.provider<>'stripe' or a.owner_id<>c.owner_id or a.mode<>c.mode or r.owner_id is distinct from c.owner_id
  or r.billing_parent_id is not null or r.lemon_subscription_id is not null or r.stripe_subscription_id is not null
  or public.v2_billing_exempt_single(rid) is not false or a.switch_started_at is not null
  or (p_session is null and (c.state='opening' and c.session_id is null and p_state='expired'
    and c.expires_at+interval '5 minutes'<now()) is not true)
  or (p_session is not null and (p_session!~'^cs_(live|test)_' or split_part(p_session,'_',2)<>c.mode))
  or (c.session_id is not null and c.session_id is distinct from p_session)
  or (c.subscription_id is not null and c.subscription_id is distinct from p_subscription)
  or (p_subscription is not null and c.customer_id is not null and c.customer_id is distinct from p_customer)
 then raise exception 'STRIPE_BINDING'; end if;
 if c.state in ('expired','cancelled') then return jsonb_build_object('ignored',true); end if;
 if p_state in ('open','expired') then
  if c.state not in ('opening','open') or p_subscription is not null then raise exception 'STRIPE_ALREADY_PAID'; end if;
  update public.v2_stripe_checkouts set state=p_state,session_id=p_session,updated_at=now() where id=p_id;
  return jsonb_build_object('state',p_state);
 end if;
 if p_customer is null or p_subscription is null or p_customer!~'^cus_[A-Za-z0-9]+$' or p_subscription!~'^sub_[A-Za-z0-9]+$'
  or (c.subscription_id is null and (c.price_id,c.quantity) is distinct from (p_price,p_quantity))
  or (a.external_customer_id is not null and a.external_customer_id<>p_customer)
  or (c.subscription_id is not null and a.external_subscription_id is distinct from p_subscription and c.state in ('active','past_due'))
  or (p_quantity>1 and (p_plan<>'advanced' or p_cycle<>'month'))
 then raise exception 'STRIPE_SUBSCRIPTION'; end if;
 -- Incomplete initial payments cannot consume a trial or grant access.
 if p_state='processing' or (p_state in ('past_due','cancelled') and c.state in ('opening','open','processing')) then
  if c.state in ('opening','open','processing') then
   update public.v2_stripe_checkouts set session_id=p_session,customer_id=p_customer,subscription_id=p_subscription,
    state=case when p_state='cancelled' then 'cancelled' else 'processing' end,updated_at=now() where id=p_id;
  end if;
  return jsonb_build_object('state',p_state);
 end if;
 if p_state not in ('active','past_due','cancelled') or p_receipt is null then raise exception 'STRIPE_STATUS'; end if;
 if exists(select 1 from public.v2_billing_events where event_id='provider_stripe_'||a.mode||'_'||p_receipt) then
  return jsonb_build_object('ignored',true);
 end if;
 changed:=p_state='active' and (c.price_id,c.quantity) is distinct from (p_price,p_quantity);
 if changed and (select count(*) from public.v2_branches where root_id=rid and status<>'archived')>=p_quantity
 then raise exception 'STRIPE_BRANCHES'; end if;
 update public.v2_payment_accounts set external_subscription_id=p_subscription,external_customer_id=p_customer,
   plan_code=case when p_state='active' then p_plan else plan_code end,
   billing_cycle=case when p_state='active' then p_cycle else billing_cycle end where restaurant_id=rid;
 if public.v2_apply_payment_event(rid,'stripe',a.mode,p_customer,p_subscription,p_receipt,now(),p_lease,
    p_state,p_paid_until,p_cancel,p_ended) is not true then raise exception 'STRIPE_RECEIPT'; end if;
 if p_state='active' then
  perform public.v2_branch_apply_capacity(rid,p_lease,'stripe',p_subscription,p_quantity);
  -- A paid purchase ends the free trial without granting extra days on cancellation.
  update public.v2_restaurants set trial_ends_at=now() where id=rid and trial_ends_at>now();
 end if;
 update public.v2_stripe_checkouts set state=p_state,session_id=p_session,customer_id=p_customer,
   subscription_id=p_subscription,price_id=case when p_state='active' then p_price else price_id end,
   quantity=case when p_state='active' then p_quantity else quantity end,updated_at=now() where id=p_id;
 if changed then
  target:=now()+case when a.mode='live' then interval '24 hours' else interval '1 minute' end;
  update public.v2_billing_state set plan_change_next_at=target where restaurant_id=rid;
 end if;
 return jsonb_build_object('state',p_state,'next_at',target);
end $$;
revoke all on function public.v2_stripe_begin(uuid,uuid,uuid,text,text,text,text,integer,text),
 public.v2_stripe_apply(uuid,uuid,text,text,text,text,text,text,text,integer,timestamptz,boolean,timestamptz,text)
 from public,anon,authenticated;
grant execute on function public.v2_stripe_begin(uuid,uuid,uuid,text,text,text,text,integer,text),
 public.v2_stripe_apply(uuid,uuid,text,text,text,text,text,text,text,integer,timestamptz,boolean,timestamptz,text)
 to service_role;

do $$
begin
 if to_regprocedure('public.v2_billing_source_before_stripe_98(uuid)') is null then
  execute replace(pg_get_functiondef('public.v2_billing_source(uuid)'::regprocedure),
    'CREATE OR REPLACE FUNCTION public.v2_billing_source(','CREATE OR REPLACE FUNCTION public.v2_billing_source_before_stripe_98(');
 end if;
end $$;
revoke all on function public.v2_billing_source_before_stripe_98(uuid) from public,anon,authenticated,service_role;
create or replace function public.v2_billing_source(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb:=public.v2_billing_source_before_stripe_98(p_restaurant); c public.v2_stripe_checkouts;
begin
 if data is null or auth.uid() is null or data->>'management_provider' is distinct from 'stripe' then return data; end if;
 select x.* into c from public.v2_stripe_checkouts x join public.v2_restaurants r on r.id=x.restaurant_id
 where r.id=p_restaurant and r.owner_id=auth.uid() and x.owner_id=auth.uid() order by x.created_at desc limit 1;
 if not found then return data; end if;
 return data||jsonb_build_object('provider','stripe','mode',c.mode,
  'can_checkout',c.state in ('expired','cancelled'),'source_ended',c.state in ('expired','cancelled'),
  'can_switch_provider',false,'checkout_pending',c.state in ('opening','open','processing'),
  'payment_pending',c.state='processing','resume_checkout',c.state in ('opening','open'));
end $$;
revoke all on function public.v2_billing_source(uuid) from public,anon;
grant execute on function public.v2_billing_source(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
