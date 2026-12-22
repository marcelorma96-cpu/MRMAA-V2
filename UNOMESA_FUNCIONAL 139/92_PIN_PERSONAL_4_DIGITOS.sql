-- PIN personales de cuatro dígitos para eliminaciones. Ejecutar después de SQL 91.
begin;
set local lock_timeout = '5s';

-- El largo original se conserva al migrar, incluso si el PIN inicia con cero.
alter table unomesa_pin.signers
  add column if not exists pin_digits smallint not null default 6 check (pin_digits in (4,6));
alter table unomesa_pin.signers alter column pin_digits set default 4;

create or replace function unomesa_pin.options(r uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare is_enabled boolean;
begin
  if not unomesa_pin.allowed(r,false) then raise insufficient_privilege; end if;
  select enabled into is_enabled from unomesa_pin.policy where restaurant_id=r;
  return jsonb_build_object('enabled',coalesce(is_enabled,false),'signers',coalesce((
    select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'admin',s.admin_pin,'digits',s.pin_digits) order by s.name,s.id)
    from unomesa_pin.signers s where s.restaurant_id=r and (is_enabled or unomesa_pin.allowed(r,true))
  ),'[]'::jsonb));
end;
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
    if secret is null or secret !~ '^[0-9]{4}$' then return 'format'; end if;
    if operation='add' and (coalesce(length(label),0) not between 1 and 120 or is_admin is null) then return 'name'; end if;
    if operation='reset' and not exists(select 1 from unomesa_pin.signers where restaurant_id=r and id=signer) then return 'refresh'; end if;
    if operation='add' and exists(select 1 from unomesa_pin.signers where restaurant_id=r and lower(name)=lower(label)) then return 'duplicate_name'; end if;
    if exists(select 1 from unomesa_pin.signers where restaurant_id=r and (operation='add' or id<>signer) and extensions.crypt(secret,pin_hash)=pin_hash) then return 'duplicate_pin'; end if;
    if operation='add' then
      insert into unomesa_pin.signers(restaurant_id,name,admin_pin,pin_digits,pin_hash) values(r,label,is_admin,4,extensions.crypt(secret,extensions.gen_salt('bf',10)));
    else
      update unomesa_pin.signers set pin_digits=4,pin_hash=extensions.crypt(secret,extensions.gen_salt('bf',10)),failures=0,locked_until=null where restaurant_id=r and id=signer;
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
  if secret is null or length(secret) <> s.pin_digits or secret !~ '^[0-9]+$' or extensions.crypt(secret,s.pin_hash) is distinct from s.pin_hash then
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

notify pgrst, 'reload schema';
commit;
