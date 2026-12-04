-- UnoMesa. Restablece el plazo de quince minutos para abrir una compra de Apple.
-- Ejecutar después de SQL 86. La instalación conserva todas las filas existentes.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $$
begin
 if to_regprocedure('public.v2_billing_source_before_origin_86(uuid)') is null
  or to_regprocedure('public.v2_apple_first_sheet(uuid,uuid,uuid,uuid,text,text)') is null
 then raise exception 'Instale primero la actualización SQL 86.'; end if;
end $$;

-- Apply the same limit to existing first sheets that used the year 9999.
-- StoreKit's explicit pending result still requires verification or resolution.
create or replace function public.v2_apple_intent_deadline(i public.v2_apple_checkout_intents)
returns timestamptz language sql stable set search_path='' as $$
 select case when i.first_sheet_state='armed'
  then least(i.expires_at,i.first_sheet_started_at+interval '15 minutes')
  else i.expires_at end
$$;
revoke all on function public.v2_apple_intent_deadline(public.v2_apple_checkout_intents)
 from public,anon,authenticated,service_role;

alter table public.v2_apple_checkout_abandonments drop constraint if exists v2_apple_checkout_abandonments_check;
alter table public.v2_apple_checkout_abandonments add constraint v2_apple_checkout_abandonments_check
 check ((completed_at is null and evidence is null) or (completed_at is not null and evidence is not null
   and evidence in ('store_restore','owner_checked_history','checkout_timeout')));

-- Call only under the restaurant/intent lock. A timeout records the original
-- attempt for signed late-payment alerts. It is never evidence a charge failed.
create or replace function public.v2_apple_archive_expired_intent(i public.v2_apple_checkout_intents)
returns void language plpgsql set search_path='' as $$
declare token uuid;
begin
 if i.first_sheet_state is distinct from 'armed' or i.first_sheet_started_at is null
    or i.first_sheet_product is null or i.released_at is not null
    or public.v2_apple_intent_deadline(i)>now() then return; end if;
 select s.account_token into token from public.v2_store_identity s
 join public.v2_apple_identity_owners o using(restaurant_id)
 where s.restaurant_id=i.restaurant_id and o.owner_id=i.owner_id;
 if token is null then return; end if;
 insert into public.v2_apple_checkout_abandonments (
  restaurant_id,owner_id,epoch,checkout_snapshot,requested_at,completed_at,evidence)
 select i.restaurant_id,i.owner_id,i.first_sheet_started_at,
  jsonb_build_object('kind','first_apple_sheet','accountToken',token,'attempt',i.attempt,
    'product',i.first_sheet_product,'startedAt',i.first_sheet_started_at,'state',i.first_sheet_state),
  now(),now(),'checkout_timeout'
 where not exists(select 1 from public.v2_apple_checkout_abandonments a
  where a.restaurant_id=i.restaurant_id and a.owner_id=i.owner_id and a.completed_at is not null
   and a.checkout_snapshot->>'attempt'=i.attempt::text);
end $$;
revoke all on function public.v2_apple_archive_expired_intent(public.v2_apple_checkout_intents)
 from public,anon,authenticated,service_role;

create or replace function public.v2_apple_protect_first_sheet() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.first_sheet_state in ('armed','pending') and old.released_at is null
  and public.v2_apple_intent_deadline(old)>now() and new.first_sheet_state is not null
  and (new.released_at is not null or new.attempt is distinct from old.attempt or
       new.owner_id is distinct from old.owner_id or new.expires_at is distinct from old.expires_at) then
  raise exception 'APPLE_CHECKOUT_PENDING';
 end if;
 if new.attempt is distinct from old.attempt then
  perform public.v2_apple_archive_expired_intent(old);
  new.first_sheet_state:=null; new.first_sheet_product:=null; new.first_sheet_started_at:=null;
 end if;
 return new;
end $$;

create or replace function public.v2_apple_first_sheet(
 p_restaurant uuid,p_owner uuid,p_lease uuid,p_attempt uuid,p_product text,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare intent public.v2_apple_checkout_intents; token uuid;
begin
 if p_attempt is null or p_action is null or p_action not in ('prepare','arm','pending','cancel') then raise exception 'APPLE_ATTEMPT'; end if;
 perform 1 from public.v2_restaurants where id=p_restaurant and owner_id=p_owner and billing_parent_id is null
  and access_status not in ('suspended','deleted') for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 perform 1 from public.v2_billing_state where restaurant_id=p_restaurant and lease_token=p_lease and lease_until>clock_timestamp() for update;
 if not found then raise exception 'STORE_LOCK'; end if;
 select * into intent from public.v2_apple_checkout_intents where restaurant_id=p_restaurant for update;
 if p_action='prepare' then
  if p_product is null or length(p_product)>140 or p_product='' then raise exception 'APPLE_PRODUCT_OR_PROOF'; end if;
  token:=public.v2_apple_prepare(p_restaurant,p_owner,p_lease);
  if intent.first_sheet_state in ('armed','pending') and intent.released_at is null
     and public.v2_apple_intent_deadline(intent)>now() then
   return jsonb_build_object('accountToken',token,'restoreFirstApple',true,'firstAppleState',intent.first_sheet_state,
    'firstAppleRetryAt',case when intent.first_sheet_state='armed' then public.v2_apple_intent_deadline(intent) end);
  end if;
  perform public.v2_apple_open_intent(p_restaurant,p_owner,p_lease,p_attempt);
  update public.v2_apple_checkout_intents set first_sheet_state='prepared',first_sheet_product=p_product,
   first_sheet_started_at=date_trunc('milliseconds',clock_timestamp()) where restaurant_id=p_restaurant;
  return jsonb_build_object('accountToken',token,'firstAppleSheet',true);
 end if;
 if intent.owner_id is distinct from p_owner or intent.attempt is distinct from p_attempt or intent.released_at is not null then return 'false'::jsonb; end if;
 if p_action='arm' and intent.first_sheet_state='prepared' and intent.expires_at>now() then
  -- Keep the physical sentinel used by automatic account retention. Billing
  -- only uses the bounded deadline; retention must not delete these rows.
  update public.v2_apple_checkout_intents set first_sheet_state='armed',
   expires_at='9999-12-31T23:59:59Z' where restaurant_id=p_restaurant;
 elsif p_action='pending' and intent.first_sheet_state in ('armed','pending') then
  -- Pending approval is reported by StoreKit after opening the purchase sheet.
  if exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=p_restaurant and a.provider<>'apple') then
   return 'false'::jsonb;
  end if;
  update public.v2_apple_checkout_intents set first_sheet_state='pending' where restaurant_id=p_restaurant;
 elsif p_action='cancel' and intent.first_sheet_state='armed' then
  update public.v2_apple_checkout_intents set first_sheet_state=null,released_at=now() where restaurant_id=p_restaurant;
 else return 'false'::jsonb;
 end if;
 return 'true'::jsonb;
end $$;

create or replace function public.v2_apple_guard_provider_checkout() returns trigger
language plpgsql security definer set search_path='' as $$
declare intent public.v2_apple_checkout_intents;
begin
 if new.provider='apple' then return new; end if;
 perform 1 from public.v2_restaurants where id=new.restaurant_id for update;
 select * into intent from public.v2_apple_checkout_intents where restaurant_id=new.restaurant_id for update;
 if not found or intent.released_at is not null then return new; end if;
 if public.v2_apple_intent_deadline(intent)>now() then raise exception 'APPLE_CHECKOUT_PENDING'; end if;
 perform public.v2_apple_archive_expired_intent(intent);
 return new;
end $$;

-- These two older routines share the same intent predicate. Keep their other
-- guards and grants, including paid renewals and outstanding Play approvals.
do $$
declare signature text; definition text;
 old_predicate text:='i.released_at is null and i.expires_at>now()';
 new_predicate text:='i.released_at is null and public.v2_apple_intent_deadline(i)>now()';
begin
 foreach signature in array array[
  'public.v2_billing_source_releasable(public.v2_restaurants,public.v2_payment_accounts)',
  'public.v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text)'
 ] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  if strpos(definition,new_predicate)>0 then continue; end if;
  if strpos(definition,old_predicate)=0 then raise exception 'No se encontró la condición de intento en %',signature; end if;
  execute replace(definition,old_predicate,new_predicate);
 end loop;
end $$;

-- Replacing an unexposed checkout preserves its row for signed webhooks.
-- Once an offer was saved, link expiry does not prove that no order exists.
create or replace function public.v2_lemon_checkout_never_exposed(
 c public.v2_lemon_checkouts,p_at timestamptz)
returns boolean language sql immutable set search_path='' as $$
 select c.subscription_id is null and c.customer_id is null and c.order_id is null
   and c.checkout_id is null and c.checkout_url is null
   and c.expires_at is not null and c.expires_at<p_at;
$$;
revoke all on function public.v2_lemon_checkout_never_exposed(public.v2_lemon_checkouts,timestamptz)
 from public,anon,authenticated,service_role;

create or replace function public.v2_lemon_prepare_checkout(
 p_restaurant uuid, p_owner uuid, p_lease uuid, p_mode text, p_attempt uuid,
 p_email text, p_store text, p_variant text, p_plan text, p_cycle text,
 p_branches integer, p_expires timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_attempt is null or nullif(trim(p_email),'') is null or p_expires is null or p_expires<=clock_timestamp()
 then raise exception 'INVALID_CHECKOUT'; end if;
 perform public.v2_pin_billing_provider(p_restaurant,'lemon_squeezy',p_mode,p_lease);
 if exists(select 1 from public.v2_lemon_checkouts c where c.restaurant_id=p_restaurant and
    c.subscription_id is null and c.retry_cleared_at is null
    and not public.v2_lemon_checkout_never_exposed(c,clock_timestamp()))
 then raise exception 'WEB_CHECKOUT_REVIEW'; end if;
 insert into public.v2_lemon_checkouts(
  id,restaurant_id,owner_id,owner_email,store_id,variant_id,plan_code,billing_cycle,branch_quantity,expires_at
 )
 select p_attempt,r.id,r.owner_id,lower(p_email),p_store,p_variant,p_plan,p_cycle,p_branches,p_expires
  from public.v2_restaurants r where r.id=p_restaurant and r.owner_id=p_owner
  and r.billing_parent_id is null and r.access_status not in ('suspended','deleted');
 if not found then raise exception 'STORE_ACCESS'; end if;
 return true;
end $$;
revoke all on function public.v2_lemon_prepare_checkout(uuid,uuid,uuid,text,uuid,text,text,text,text,text,integer,timestamptz)
 from public,anon,authenticated;
grant execute on function public.v2_lemon_prepare_checkout(uuid,uuid,uuid,text,uuid,text,text,text,text,text,integer,timestamptz)
 to service_role;

-- Preserve the SQL 84 projection underneath the original-provider wrapper.
create or replace function public.v2_billing_source_before_origin_86(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb:=public.v2_billing_source_before_checkout_84(p_restaurant);
 root uuid; intent public.v2_apple_checkout_intents;
begin
 if data is null or auth.uid() is null then return data; end if;
 select b.id into root from public.v2_restaurants r join public.v2_restaurants b on b.id=coalesce(r.billing_parent_id,r.id)
 where r.id=p_restaurant and b.owner_id=auth.uid() and r.owner_id=auth.uid();
 if root is null then return data; end if;
 if data->>'provider'='lemon_squeezy' and (data->>'has_subscription')::boolean is not true and exists(
  select 1 from public.v2_lemon_checkouts c where c.restaurant_id=root and c.owner_id=auth.uid()
   and c.subscription_id is null and c.retry_cleared_at is null
   and not public.v2_lemon_checkout_never_exposed(c,now()))
 then return data||jsonb_build_object('checkout_pending',true,'can_switch_provider',false); end if;
 if data->>'provider' is null and not exists(select 1 from public.v2_payment_accounts a where a.restaurant_id=root) then
  select * into intent from public.v2_apple_checkout_intents i where i.restaurant_id=root and i.owner_id=auth.uid()
   and i.released_at is null and i.first_sheet_state in ('armed','pending') and public.v2_apple_intent_deadline(i)>now();
  if found then
   return data||jsonb_build_object('first_apple_state',intent.first_sheet_state,'first_apple_retry_at',
    case when intent.first_sheet_state='armed' then public.v2_apple_intent_deadline(intent) end);
  end if;
 end if;
 return data;
end $$;

notify pgrst,'reload schema';
commit;
