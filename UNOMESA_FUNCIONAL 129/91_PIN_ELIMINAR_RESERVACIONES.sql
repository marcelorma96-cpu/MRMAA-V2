-- UnoMesa 97. Requiere los SQL 89 y 90. Se activa por restaurante desde Seguridad.
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regprocedure('public.v2_stamp_reservation_deletion_device()') is null then
    raise exception 'Ejecute primero el SQL 90 de dispositivos.';
  end if;
end $$;
alter table public.v2_audit_log add column if not exists deletion_authorizer_id uuid;
create schema if not exists unomesa_pin;
revoke all on schema unomesa_pin from public, anon, authenticated;
grant usage on schema unomesa_pin to authenticated;

create table if not exists unomesa_pin.policy (
  restaurant_id uuid primary key references public.v2_restaurants(id) on delete cascade,
  enabled boolean not null default false
);
create table if not exists unomesa_pin.signers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  admin_pin boolean not null,
  pin_hash text not null,
  failures integer not null default 0,
  locked_until timestamptz
);
create unique index if not exists unomesa_pin_signer_name on unomesa_pin.signers (restaurant_id,lower(name));
alter table unomesa_pin.policy enable row level security;
alter table unomesa_pin.signers enable row level security;
revoke all on unomesa_pin.policy,unomesa_pin.signers from public,anon,authenticated;

create or replace function unomesa_pin.allowed(r uuid, admin_only boolean)
returns boolean language sql stable security invoker set search_path=pg_catalog,public as $$
  select auth.uid() is not null and coalesce(public.v2_mfa_session_allowed(),false)
     and coalesce(public.v2_has_role(r, case when admin_only then array['administrador','admin'] else array['administrador','admin','gerente'] end),false)
     and coalesce(public.v2_can_read(r),false);
$$;

-- Don't race enable/revoke with an approval. No shared session identifiers or PINs in the audit.
create or replace function unomesa_pin.options(r uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare is_enabled boolean;
begin
  if not unomesa_pin.allowed(r,false) then raise insufficient_privilege; end if;
  select enabled into is_enabled from unomesa_pin.policy where restaurant_id=r;
  return jsonb_build_object('enabled',coalesce(is_enabled,false),'signers',coalesce((
    select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'admin',s.admin_pin) order by s.name,s.id)
    from unomesa_pin.signers s where s.restaurant_id=r and (is_enabled or unomesa_pin.allowed(r,true))
  ),'[]'::jsonb));
end;
$$;
create or replace function public.v2_reservation_pin_options(p_restaurant uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
  select unomesa_pin.options(p_restaurant);
$$;

create or replace function unomesa_pin.configure(r uuid, operation text, signer uuid, person text, is_admin boolean, secret text)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  label text := regexp_replace(person,'^[[:space:]]+|[[:space:]]+$','','g');
  on_now boolean;
begin
  if not unomesa_pin.allowed(r,true) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('unomesa-reservation-pin:'||r,0));
  select enabled into on_now from unomesa_pin.policy where restaurant_id=r;
  if operation in ('enable','disable') then
    if operation='enable' and not exists(select 1 from unomesa_pin.signers where restaurant_id=r and admin_pin) then return 'need_admin'; end if;
    insert into unomesa_pin.policy(restaurant_id,enabled) values(r,operation='enable')
      on conflict(restaurant_id) do update set enabled=excluded.enabled;
  elsif operation='add' or operation='reset' then
    if secret is null or secret !~ '^[0-9]{6}$' then return 'format'; end if;
    if operation='add' and (coalesce(length(label),0) not between 1 and 120 or is_admin is null) then return 'name'; end if;
    if operation='reset' and not exists(select 1 from unomesa_pin.signers where restaurant_id=r and id=signer) then return 'refresh'; end if;
    if operation='add' and exists(select 1 from unomesa_pin.signers where restaurant_id=r and lower(name)=lower(label)) then return 'duplicate_name'; end if;
    if exists(select 1 from unomesa_pin.signers where restaurant_id=r and (operation='add' or id<>signer) and extensions.crypt(secret,pin_hash)=pin_hash) then return 'duplicate_pin'; end if;
    if operation='add' then
      insert into unomesa_pin.signers(restaurant_id,name,admin_pin,pin_hash) values(r,label,is_admin,extensions.crypt(secret,extensions.gen_salt('bf',10)));
    else
      update unomesa_pin.signers set pin_hash=extensions.crypt(secret,extensions.gen_salt('bf',10)),failures=0,locked_until=null where restaurant_id=r and id=signer;
    end if;
  elsif operation='remove' then
    if on_now and exists(select 1 from unomesa_pin.signers where restaurant_id=r and id=signer and admin_pin)
       and not exists(select 1 from unomesa_pin.signers where restaurant_id=r and id<>signer and admin_pin) then return 'need_admin'; end if;
    delete from unomesa_pin.signers where restaurant_id=r and id=signer;
    if not found then return 'refresh'; end if;
  else return 'refresh';
  end if;
  return 'ok';
end;
$$;
create or replace function public.v2_manage_reservation_pin(p_restaurant uuid,p_operation text,p_signer uuid default null,p_name text default null,p_admin boolean default null,p_pin text default null)
returns text language sql security invoker set search_path=pg_catalog as $$
  select unomesa_pin.configure(p_restaurant,p_operation,p_signer,p_name,p_admin,p_pin);
$$;

-- Only a verified authority can set approval context; a wrong PIN returns a result so the counter commits.
create or replace function unomesa_pin.approve(r uuid, signer uuid, secret text, ids uuid[], permanent boolean, admin_required boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s unomesa_pin.signers%rowtype; attempts int;
begin
  if not unomesa_pin.allowed(r,permanent) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||r,0));
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled) then return '{"code":"refresh"}'; end if;
  select * into s from unomesa_pin.signers where restaurant_id=r and id=signer for update;
  if not found then return '{"code":"refresh"}'; end if;
  if (admin_required or permanent or cardinality(ids)>1) and not s.admin_pin then return '{"code":"admin_required"}'; end if;
  if s.locked_until>clock_timestamp() then return '{"code":"locked"}'; end if;
  if secret is null or secret !~ '^[0-9]{6}$' or extensions.crypt(secret,s.pin_hash) is distinct from s.pin_hash then
    attempts := case when s.locked_until is not null then 1 else s.failures+1 end;
    update unomesa_pin.signers set failures=attempts,locked_until=case when attempts>=5 then clock_timestamp()+interval '15 minutes' end where id=s.id;
    return jsonb_build_object('code',case when attempts>=5 then 'locked' else 'invalid_pin' end);
  end if;
  if s.failures<>0 or s.locked_until is not null then
    update unomesa_pin.signers set failures=0,locked_until=null where id=s.id;
  end if;
  perform set_config('unomesa.pin_approval',jsonb_build_object('r',r,'u',auth.uid(),'signer',s.id,'ids',ids,'permanent',permanent,'admin',s.admin_pin,'name',s.name)::text,true);
  return jsonb_build_object('code','ok','name',s.name);
end;
$$;

-- This also protects older clients that call the name-and-reason RPC directly.
create or replace function unomesa_pin.guard_audit()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare proof jsonb; permanent boolean:=new.action='eliminado_definitivamente';
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||new.restaurant_id,0));
  new.deletion_authorizer_id := null;
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=new.restaurant_id and enabled) then return new; end if;
  proof:=nullif(current_setting('unomesa.pin_approval',true),'')::jsonb;
  if proof->>'r' is distinct from new.restaurant_id::text or proof->>'u' is distinct from auth.uid()::text
     or (proof->'ids' ? new.record_id::text) is not true or (proof->>'permanent')::boolean is distinct from permanent
     or proof->>'name' is distinct from new.deletion_name
     or ((permanent or jsonb_array_length(proof->'ids')>1 or coalesce((new.old_data->>'deposit')::numeric,0)>0) and (proof->>'admin')::boolean is not true) then
    raise exception 'Se requiere autorización por PIN. Vuelva a abrir la confirmación.';
  end if;
  new.deletion_authorizer_id:=(proof->>'signer')::uuid;
  return new;
end;
$$;
drop trigger if exists v2_reservation_pin_guard on public.v2_audit_log;
-- Its name sorts after the SQL 89 signature trigger.
create trigger v2_reservation_pin_guard before insert on public.v2_audit_log
for each row when (new.table_name='v2_reservations' and new.action in ('enviado_papelera','eliminado_definitivamente') and auth.uid() is not null)
execute function unomesa_pin.guard_audit();

create or replace function public.v2_delete_reservations_with_pin(p_restaurant uuid,p_ids uuid[],p_signer uuid,p_pin text,p_reason text,p_permanent boolean default false)
returns text language plpgsql security invoker set search_path=pg_catalog,public as $$
declare clean_ids uuid[]; actual integer; deposited boolean; approval jsonb;
 previous text:=coalesce(current_setting('unomesa.pin_approval',true),'');
begin
  if p_permanent is null or not unomesa_pin.allowed(p_restaurant,p_permanent) then raise insufficient_privilege; end if;
  if coalesce(cardinality(p_ids),0)=0 or array_position(p_ids,null::uuid) is not null then return 'refresh'; end if;
  select array_agg(distinct id order by id) into clean_ids from unnest(p_ids) id;
  select count(*),bool_or(coalesce(locked.deposit,0)>0) into actual,deposited from (
    select r.deposit from public.v2_reservations r where r.id=any(clean_ids) and r.restaurant_id=p_restaurant
      and (r.deleted_at is not null)=p_permanent order by r.id for update
  ) locked;
  if actual<>cardinality(clean_ids) then return 'refresh'; end if;
  approval:=unomesa_pin.approve(p_restaurant,p_signer,p_pin,clean_ids,p_permanent,deposited);
  if approval->>'code'<>'ok' then return approval->>'code'; end if;
  perform public.v2_delete_reservations_with_reason(p_restaurant,clean_ids,approval->>'name',p_reason,p_permanent);
  perform set_config('unomesa.pin_approval',previous,true);
  return 'ok';
end;
$$;

-- Read the amounts for the actual selection; the write rechecks under row locks.
create or replace function public.v2_reservation_pin_prompt(p_restaurant uuid,p_ids uuid[],p_permanent boolean default false)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare options jsonb; n integer; paid numeric;
begin
  if p_permanent is null or not unomesa_pin.allowed(p_restaurant,p_permanent) then raise insufficient_privilege; end if;
  options:=unomesa_pin.options(p_restaurant);
  select count(*),coalesce(sum(greatest(r.deposit,0)),0) into n,paid from public.v2_reservations r
    where r.restaurant_id=p_restaurant and r.id=any(p_ids) and (r.deleted_at is not null)=p_permanent;
  if n=0 or n<>(select count(distinct id) from unnest(p_ids) id) then
    raise exception 'La selección cambió. Actualice la lista y revise las reservaciones.';
  end if;
  return options || jsonb_build_object('count',n,'deposit',paid,'admin_required',p_permanent or n>1 or paid>0);
end;
$$;
revoke all on function public.v2_reservation_pin_prompt(uuid,uuid[],boolean) from public,anon;
grant execute on function public.v2_reservation_pin_prompt(uuid,uuid[],boolean) to authenticated;

revoke all on all functions in schema unomesa_pin from public,anon,authenticated;
grant execute on function unomesa_pin.allowed(uuid,boolean),unomesa_pin.options(uuid),unomesa_pin.configure(uuid,text,uuid,text,boolean,text),
  unomesa_pin.approve(uuid,uuid,text,uuid[],boolean,boolean) to authenticated;
revoke all on function public.v2_reservation_pin_options(uuid),public.v2_manage_reservation_pin(uuid,text,uuid,text,boolean,text),
  public.v2_delete_reservations_with_pin(uuid,uuid[],uuid,text,text,boolean) from public,anon;
grant execute on function public.v2_reservation_pin_options(uuid),public.v2_manage_reservation_pin(uuid,text,uuid,text,boolean,text),
  public.v2_delete_reservations_with_pin(uuid,uuid[],uuid,text,text,boolean) to authenticated;
create or replace function public.v2_trash_page_with_deletion_details(
  p_restaurant uuid, p_search text default '', p_offset integer default 0, p_limit integer default 50
) returns table(row_data jsonb,total_count bigint) language sql stable security invoker set search_path = pg_catalog,public as $$
  select p.row_data || jsonb_strip_nulls(jsonb_build_object(
    'deletion_name',a.deletion_name,'deletion_reason',a.deletion_reason,'deletion_actor',a.actor_name,'deletion_device',a.deletion_device,'deletion_pin_verified',a.deletion_pin_verified)),
    p.total_count
  from public.v2_trash_page(p_restaurant,p_search,p_offset,p_limit) with ordinality p
  left join lateral (
    select h.deletion_name,h.deletion_reason,h.actor_name,h.deletion_device,(h.deletion_authorizer_id is not null) as deletion_pin_verified from public.v2_audit_log h
    where p.row_data->>'entity'='reservaciones' and h.restaurant_id=p_restaurant
      and h.table_name='v2_reservations' and h.action='enviado_papelera'
      and h.changed_at=(p.row_data->>'deleted_at')::timestamptz and h.record_id=(p.row_data->>'id')::uuid
    order by h.id desc limit 1
  ) a on true order by p.ordinality;
$$;
revoke all on function public.v2_trash_page_with_deletion_details(uuid,text,integer,integer) from public,anon;
grant execute on function public.v2_trash_page_with_deletion_details(uuid,text,integer,integer) to authenticated;

-- Expose the recorded signature and reason in the existing admin-only history.
create or replace function public.v2_security_history(p_restaurant uuid,p_search text default '',p_page integer default 1)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare
 term text := lower(btrim(coalesce(p_search,'')));
 output jsonb;
 fields text[] := array['label','client_name','name','quote_number','event_date','event_time','status','guests','area','deposit','total','deleted_at'];
begin
 if auth.uid() is null or not exists(select 1 from public.v2_members m where m.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.status='activo' and m.role in ('administrador','admin'))
    or not coalesce(public.v2_can_read(p_restaurant),false)
 then raise exception 'Acceso restringido al historial.' using errcode='42501'; end if;
 if length(term)>150 or p_page is null or p_page<1 then raise exception 'Búsqueda o página inválida.' using errcode='22023'; end if;
 with history as not materialized (
   select a.*, coalesce(nullif(a.new_data->>'id',''),nullif(a.old_data->>'id',''),to_jsonb(a)->>'record_id') as entity_key
   from public.v2_audit_log a where a.restaurant_id=p_restaurant
 ), related as (
   select distinct h.table_name,h.entity_key from history h
   where term<>'' and h.entity_key is not null and (h.entity_key=term or exists(
     select 1 from (values (h.old_data->>'client_name'),(h.new_data->>'client_name'),(h.old_data->>'name'),(h.new_data->>'name'),
       (h.old_data->>'label'),(h.new_data->>'label'),(h.old_data->>'quote_number'),(h.new_data->>'quote_number')) n(v)
     where strpos(lower(n.v),term)>0))
   union
   select 'v2_reservations',r.id::text from public.v2_reservations r where term<>'' and r.restaurant_id=p_restaurant and strpos(lower(r.client_name),term)>0
 ), matches as materialized (
   select h.id,h.changed_at from history h where term='' or
     (h.table_name,h.entity_key) in (select table_name,entity_key from related) or
     exists(select 1 from (values (h.actor_name::text),(h.actor_role::text),(replace(h.action::text,'_',' ')),(h.action::text),
       (h.old_data->>'event_date'),(h.new_data->>'event_date')) x(v) where strpos(lower(x.v),term)>0)
 ), totals as (select count(*) as total from matches),
 bounds as (select total,least(p_page::bigint,greatest(1,(total+9)/10)) as page from totals),
 picked as (
   select m.id from matches m order by m.changed_at desc,m.id desc limit 10 offset (select (page-1)*10 from bounds)
 ), details as (
   select h.id,h.table_name,h.entity_key as entity_id,h.action,h.changed_by,h.actor_name,h.actor_role,h.changed_at,h.deletion_name,h.deletion_reason,h.deletion_device,(h.deletion_authorizer_id is not null) as deletion_pin_verified,
    (select jsonb_object_agg(x.key,x.value) from jsonb_each(coalesce(nullif(h.old_data::jsonb,'null'::jsonb),'{}'::jsonb)) x where x.key=any(fields)) as old_data,
    (select jsonb_object_agg(x.key,x.value) from jsonb_each(coalesce(nullif(h.new_data::jsonb,'null'::jsonb),'{}'::jsonb)) x where x.key=any(fields)) as new_data,
    case when h.table_name='v2_reservations' then case when r.id is null then 'not_visible' when r.deleted_at is not null then 'trash' else 'present' end end as current_location,
    r.client_name as current_name,r.event_date as current_date_of_event,r.event_time as current_time_of_event,r.status as current_status
   from picked p join history h on h.id=p.id
   left join public.v2_reservations r on r.restaurant_id=p_restaurant and h.table_name='v2_reservations' and
    r.id=case when h.entity_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then h.entity_key::uuid end
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(d) order by d.changed_at desc,d.id desc) from details d),'[]'::jsonb),
   'total',b.total,'page',b.page,'has_more',b.page*10<b.total) into output from bounds b;
 return output;
end;
$$;
revoke all on function public.v2_security_history(uuid,text,integer) from public,anon;
grant execute on function public.v2_security_history(uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
