-- UnoMesa. Gestión de suscripciones con el proveedor original.
-- Aplicar después de SQL 85. La instalación no escribe filas de restaurantes,
-- compras ni suscripciones. Los comprobantes anteriores siguen siendo válidos.
begin;
set local lock_timeout='5s';
set local statement_timeout='45s';

do $$
begin
 if to_regprocedure('public.v2_billing_source_before_checkout_84(uuid)') is null
 or not exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.v2_apple_session_source(public.v2_restaurants)')
    and p.prosrc like '%t.epoch=a.switch_started_at and t.attempt=a.switch_attempt%') then
  raise exception 'Instale primero las actualizaciones de facturación hasta SQL 85.';
 end if;
end $$;

-- For an existing, settled transfer, keep the currently verified merchant. If
-- a transfer only reserved a new merchant, the last paid source retains management.
create or replace function public.v2_management_provider(p_restaurant uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare r public.v2_restaurants; a public.v2_payment_accounts; prior text;
begin
 select * into r from public.v2_restaurants where id=p_restaurant and billing_parent_id is null;
 if r.id is null then return null; end if;
 select * into a from public.v2_payment_accounts where restaurant_id=r.id;
 if a.restaurant_id is not null and a.owner_id is distinct from r.owner_id then raise exception 'STORE_OWNER_CHANGED'; end if;
 if a.external_subscription_id is not null then return a.provider; end if;
 if r.lemon_subscription_id is not null then return 'lemon_squeezy'; end if;
 if r.stripe_subscription_id is not null then return 'stripe'; end if;
 if a.switch_started_at is not null then
  select h.provider into prior from public.v2_billing_source_history h where h.restaurant_id=r.id and h.owner_id=r.owner_id
   and h.mode='live' and h.external_subscription_id is not null order by h.retired_at desc,h.id desc limit 1;
  if prior is not null then return prior; end if;
 end if;
 if a.provider is not null then return a.provider; end if;
 -- A recorded web checkout identifies its real provider. In contrast the
 -- first StoreKit sheet has no verified environment until Apple signs a
 -- transaction. SQL 76/84 already hold unresolved sheets across providers.
 if exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=r.id and c.owner_id=r.owner_id)
 then return 'lemon_squeezy'; end if;
 return null;
end $$;
revoke all on function public.v2_management_provider(uuid) from public,anon,authenticated,service_role;
grant execute on function public.v2_management_provider(uuid) to service_role;

-- An older handoff may have archived both Lemon identifiers before a
-- different store was ever paid. Allow the owner to open the original portal
-- only from a verified, complete snapshot while holding the current lease.
create or replace function public.v2_original_lemon_portal_binding(
 p_restaurant uuid,p_owner uuid,p_lease uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare h public.v2_billing_source_history; customer text;
begin
 if not exists(select 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>now())
 or not exists(select 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner and billing_parent_id is null
    and access_status not in ('suspended','deleted') and lemon_subscription_id is null and stripe_subscription_id is null)
 or public.v2_management_provider(p_restaurant) is distinct from 'lemon_squeezy' then return null; end if;
 select * into h from public.v2_billing_source_history where restaurant_id=p_restaurant and owner_id=p_owner
   and mode='live' and external_subscription_id is not null order by retired_at desc,id desc limit 1;
 customer:=h.account_snapshot->>'external_customer_id';
 if h.provider is distinct from 'lemon_squeezy' or h.external_subscription_id !~ '^[0-9]+$'
 or customer is null or customer !~ '^[0-9]+$'
 or h.account_snapshot->>'owner_id' is distinct from p_owner::text
 or h.account_snapshot->>'restaurant_id' is distinct from p_restaurant::text
 or h.account_snapshot->>'external_subscription_id' is distinct from h.external_subscription_id
 or h.lemon_identifiers->>'subscription_id' is distinct from h.external_subscription_id
 or h.lemon_identifiers->>'customer_id' is distinct from customer then return null; end if;
 return jsonb_build_object('subscription_id',h.external_subscription_id,'customer_id',customer);
end $$;
revoke all on function public.v2_original_lemon_portal_binding(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.v2_original_lemon_portal_binding(uuid,uuid,uuid) to service_role;

-- Old app versions still use the same service RPCs. Reject a different new
-- checkout inside their transaction. A signed payment already in progress for
-- the then-selected merchant can settle against its existing reservation.
create or replace function public.v2_original_provider_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare target text; management text;
begin
 if tg_table_name='v2_payment_accounts' then
  target:=new.provider;
  if tg_op='UPDATE' then
   if (new.provider,new.switch_started_at,new.switch_attempt) is not distinct from
        (old.provider,old.switch_started_at,old.switch_attempt) then return new; end if;
  elsif exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=new.restaurant_id
        and a.owner_id=new.owner_id and a.provider=target) then
   -- Existing apply/pin RPCs insert ... on conflict do nothing before reading
   -- the same binding. No new checkout or merchant is created by this insert.
   return new;
  end if;
 elsif tg_table_name='v2_lemon_checkouts' then target:='lemon_squeezy';
 else target:='apple'; end if;
 management:=public.v2_management_provider(new.restaurant_id);
 if management is not null and target is distinct from management then raise exception 'STORE_ORIGINAL_PROVIDER'; end if;
 return new;
end $$;
revoke all on function public.v2_original_provider_guard() from public,anon,authenticated,service_role;
create or replace trigger v2_original_provider_account before insert or update of provider,switch_started_at,switch_attempt
 on public.v2_payment_accounts for each row execute function public.v2_original_provider_guard();
create or replace trigger v2_original_provider_lemon_checkout before insert
 on public.v2_lemon_checkouts for each row execute function public.v2_original_provider_guard();
create or replace trigger v2_original_provider_apple_checkout before insert
 on public.v2_apple_checkout_intents for each row execute function public.v2_original_provider_guard();

do $$
declare original regprocedure:='public.v2_billing_source(uuid)'::regprocedure;
begin
 if to_regprocedure('public.v2_billing_source_before_origin_86(uuid)') is null then
  execute replace(pg_get_functiondef(original),'CREATE OR REPLACE FUNCTION public.v2_billing_source(',
    'CREATE OR REPLACE FUNCTION public.v2_billing_source_before_origin_86(');
 end if;
end $$;
revoke all on function public.v2_billing_source_before_origin_86(uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_billing_source(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb:=public.v2_billing_source_before_origin_86(p_restaurant);
 root uuid; management text; terminal boolean; sandbox boolean;
begin
 if data is null or auth.uid() is null then return data; end if;
 select b.id into root from public.v2_restaurants r join public.v2_restaurants b on b.id=coalesce(r.billing_parent_id,r.id)
  where r.id=p_restaurant and r.owner_id=auth.uid() and b.owner_id=auth.uid();
 if root is null then return data; end if;
 management:=public.v2_management_provider(root);
 terminal:=coalesce((data->>'can_switch_provider')::boolean,false) and
  ((data->>'has_subscription')::boolean is true or data->>'previous_provider' is not null);
 select exists(select 1 from public.v2_apple_sandbox_accounts s join public.v2_store_purchases p
    on p.provider='apple' and p.mode='test' and p.external_id=s.external_subscription_id and p.restaurant_id=s.restaurant_id
    where s.restaurant_id=root) into sandbox;
 return data||jsonb_build_object('management_provider',management,'source_ended',terminal,
  'has_apple_sandbox_purchase',sandbox,'can_switch_provider',management is null and coalesce((data->>'can_switch_provider')::boolean,false));
end $$;
revoke all on function public.v2_billing_source(uuid) from public,anon;
grant execute on function public.v2_billing_source(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
