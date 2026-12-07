-- UnoMesa 99. Ejecutar después del SQL 93. Los permisos son personales por restaurante.
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regprocedure('unomesa_pin.verify_signer(uuid,uuid,text,boolean)') is null then
    raise exception 'Ejecute primero el SQL 93 de protección de cambios de nombre.';
  end if;
end $$;

alter table unomesa_pin.signers
  add column if not exists delete_without_deposit boolean not null default true,
  add column if not exists delete_with_deposit boolean not null default false;

create or replace function unomesa_pin.may_delete(s unomesa_pin.signers, has_deposit boolean, admin_only boolean)
returns boolean language sql immutable set search_path=pg_catalog as $$
  select s.admin_pin or (not admin_only and
    case when has_deposit then s.delete_with_deposit else s.delete_without_deposit end);
$$;
revoke all on function unomesa_pin.may_delete(unomesa_pin.signers,boolean,boolean) from public,anon,authenticated;

-- A null deposit filter requests all signers for the settings screen.
create or replace function unomesa_pin.deletion_options(r uuid, has_deposit boolean, admin_only boolean)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare active boolean;
begin
  if not unomesa_pin.allowed(r,false) then raise insufficient_privilege; end if;
  select exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled) into active;
  return jsonb_build_object('enabled',active,'signers',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',s.id,'name',s.name,'admin',s.admin_pin,'digits',s.pin_digits,
      'delete_without_deposit',s.admin_pin or s.delete_without_deposit,
      'delete_with_deposit',s.admin_pin or s.delete_with_deposit
    ) order by s.name,s.id)
    from unomesa_pin.signers s where s.restaurant_id=r
      and (active or unomesa_pin.allowed(r,true))
      and (has_deposit is null or unomesa_pin.may_delete(s,has_deposit,admin_only))
  ),'[]'::jsonb));
end;
$$;
revoke all on function unomesa_pin.deletion_options(uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function unomesa_pin.deletion_options(uuid,boolean,boolean) to authenticated;

create or replace function unomesa_pin.options(r uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
  select unomesa_pin.deletion_options(r,null,false);
$$;

-- Create the signer and assign permissions in one transaction, or edit an existing manager by ID.
create or replace function public.v2_save_manager_deletion_permissions(
  p_restaurant uuid,p_signer uuid,p_without_deposit boolean,p_with_deposit boolean,
  p_name text default null,p_pin text default null)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare target uuid:=p_signer; result text;
begin
  if not unomesa_pin.allowed(p_restaurant,true) then raise insufficient_privilege; end if;
  if p_without_deposit is null or p_with_deposit is null then return 'refresh'; end if;
  perform pg_advisory_xact_lock(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
  if target is null then
    result:=unomesa_pin.configure(p_restaurant,'add',null,p_name,false,p_pin);
    if result<>'ok' then return result; end if;
    select id into strict target from unomesa_pin.signers
      where restaurant_id=p_restaurant and name=regexp_replace(p_name,'^[[:space:]]+|[[:space:]]+$','','g');
  end if;
  update unomesa_pin.signers set delete_without_deposit=p_without_deposit,delete_with_deposit=p_with_deposit
    where restaurant_id=p_restaurant and id=target and not admin_pin;
  if not found then return 'refresh'; end if;
  return 'ok';
end;
$$;
revoke all on function public.v2_save_manager_deletion_permissions(uuid,uuid,boolean,boolean,text,text) from public,anon,authenticated;
grant execute on function public.v2_save_manager_deletion_permissions(uuid,uuid,boolean,boolean,text,text) to authenticated;

create or replace function public.v2_reservation_pin_prompt(p_restaurant uuid,p_ids uuid[],p_permanent boolean default false)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare n integer; paid numeric; admin_only boolean;
begin
  if p_permanent is null or not unomesa_pin.allowed(p_restaurant,p_permanent) then raise insufficient_privilege; end if;
  select count(*),coalesce(sum(greatest(r.deposit,0)),0) into n,paid from public.v2_reservations r
    where r.restaurant_id=p_restaurant and r.id=any(p_ids) and (r.deleted_at is not null)=p_permanent;
  if n=0 or array_position(p_ids,null::uuid) is not null or n<>(select count(distinct id) from unnest(p_ids) id) then
    raise exception 'La selección cambió. Actualice la lista y revise las reservaciones.';
  end if;
  admin_only:=p_permanent or n>1;
  return unomesa_pin.deletion_options(p_restaurant,paid>0,admin_only)
    || jsonb_build_object('count',n,'deposit',paid,'admin_required',admin_only);
end;
$$;

-- The deletion RPC checks the actual deposits under row locks and passes that result
-- as the last argument of this existing signature.
create or replace function unomesa_pin.approve(r uuid, signer uuid, secret text, ids uuid[], permanent boolean, admin_required boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare approval jsonb; person unomesa_pin.signers%rowtype; admin_only boolean:=permanent or cardinality(ids)>1;
begin
  if not unomesa_pin.allowed(r,permanent) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||r,0));
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled) then return '{"code":"refresh"}'; end if;
  select * into person from unomesa_pin.signers where restaurant_id=r and id=signer;
  if not found then return '{"code":"refresh"}'; end if;
  if not unomesa_pin.may_delete(person,admin_required,admin_only) then
    if admin_only then return '{"code":"admin_required"}'; end if;
    return '{"code":"deletion_not_allowed"}';
  end if;
  approval:=unomesa_pin.verify_signer(r,signer,secret,admin_only);
  if approval->>'code'<>'ok' then return approval; end if;
  perform set_config('unomesa.pin_approval',jsonb_build_object('r',r,'u',auth.uid(),'signer',signer,'ids',ids,
    'permanent',permanent,'admin',approval->'admin','name',approval->>'name')::text,true);
  return approval;
end;
$$;

create or replace function unomesa_pin.guard_audit()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare proof jsonb; permanent boolean:=new.action='eliminado_definitivamente'; paid numeric;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||new.restaurant_id,0));
  new.deletion_authorizer_id:=null;
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=new.restaurant_id and enabled) then return new; end if;
  proof:=nullif(current_setting('unomesa.pin_approval',true),'')::jsonb;
  if proof->>'r' is distinct from new.restaurant_id::text or proof->>'u' is distinct from auth.uid()::text
     or (proof->'ids' ? new.record_id::text) is not true or (proof->>'permanent')::boolean is distinct from permanent
     or proof->>'name' is distinct from new.deletion_name then raise exception 'Se requiere autorización por PIN.'; end if;
  if not permanent and not coalesce(new.old_data::jsonb ? 'deposit',false) then
    select r.deposit into strict paid from public.v2_reservations r where r.restaurant_id=new.restaurant_id and r.id=new.record_id;
  else
    paid:=(new.old_data->>'deposit')::numeric;
  end if;
  if not exists(select 1 from unomesa_pin.signers s where s.restaurant_id=new.restaurant_id
    and s.id=(proof->>'signer')::uuid and s.name=new.deletion_name
    and unomesa_pin.may_delete(s,coalesce(paid,0)>0,permanent or jsonb_array_length(proof->'ids')>1)) then
    raise exception 'El PIN seleccionado no autoriza esta eliminación.';
  end if;
  new.deletion_authorizer_id:=(proof->>'signer')::uuid;
  return new;
end;
$$;
notify pgrst,'reload schema';
commit;
