-- Protección de nombres guardados, con el mismo PIN personal del restaurante.
begin;
set local lock_timeout='5s';

alter table public.v2_audit_log add column if not exists rename_authorizer_name text;
alter table public.v2_audit_log add column if not exists rename_authorizer_id uuid;

-- A receipt authorizes one exact transition within one authenticated login session.
-- Store fingerprints of the names. The PIN is never written to the receipt.
create table if not exists unomesa_pin.rename_receipts (
  restaurant_id uuid not null references public.v2_restaurants(id) on delete cascade,
  actor uuid not null,
  session_id text not null,
  entity text not null check (entity in ('v2_reservations','v2_quotes')),
  record_id uuid not null,
  old_name_hash bytea not null,
  new_name_hash bytea not null,
  linked_id uuid,
  linked_old_hash bytea,
  signer_id uuid not null references unomesa_pin.signers(id) on delete cascade,
  signer_name text not null,
  expires_at timestamptz not null,
  used_xid bigint,
  primary key (restaurant_id,actor,session_id,entity,record_id)
);
alter table unomesa_pin.rename_receipts enable row level security;
revoke all on unomesa_pin.rename_receipts from public,anon,authenticated;
create index if not exists unomesa_pin_rename_expiry on unomesa_pin.rename_receipts(expires_at);

create or replace function unomesa_pin.name_hash(v text)
returns bytea language sql immutable set search_path=pg_catalog as $$
  select sha256(convert_to(btrim(coalesce(v,'')),'UTF8'));
$$;

-- The caller has checked tenant access and the policy. Share failure counters with deletions.
create or replace function unomesa_pin.verify_signer(r uuid, signer uuid, secret text, require_admin boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s unomesa_pin.signers%rowtype; attempts integer;
begin
  select * into s from unomesa_pin.signers where restaurant_id=r and id=signer for update;
  if not found then return '{"code":"refresh"}'; end if;
  if require_admin and not s.admin_pin then return '{"code":"admin_required"}'; end if;
  if s.locked_until>clock_timestamp() then return '{"code":"locked"}'; end if;
  if secret is null or length(secret)<>s.pin_digits or secret !~ '^[0-9]+$'
     or extensions.crypt(secret,s.pin_hash) is distinct from s.pin_hash then
    attempts:=case when s.locked_until is not null then 1 else s.failures+1 end;
    update unomesa_pin.signers set failures=attempts,
      locked_until=case when attempts>=5 then clock_timestamp()+interval '15 minutes' end where id=s.id;
    return jsonb_build_object('code',case when attempts>=5 then 'locked' else 'invalid_pin' end);
  end if;
  if s.failures<>0 or s.locked_until is not null then
    update unomesa_pin.signers set failures=0,locked_until=null where id=s.id;
  end if;
  return jsonb_build_object('code','ok','name',s.name,'admin',s.admin_pin);
end;
$$;
revoke all on function unomesa_pin.verify_signer(uuid,uuid,text,boolean),unomesa_pin.name_hash(text) from public,anon,authenticated;

create or replace function unomesa_pin.approve(r uuid, signer uuid, secret text, ids uuid[], permanent boolean, admin_required boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare approval jsonb;
begin
  if not unomesa_pin.allowed(r,permanent) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||r,0));
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled) then return '{"code":"refresh"}'; end if;
  approval:=unomesa_pin.verify_signer(r,signer,secret,admin_required or permanent or cardinality(ids)>1);
  if approval->>'code'<>'ok' then return approval; end if;
  perform set_config('unomesa.pin_approval',jsonb_build_object('r',r,'u',auth.uid(),'signer',signer,'ids',ids,
    'permanent',permanent,'admin',approval->'admin','name',approval->>'name')::text,true);
  return approval;
end;
$$;

create or replace function public.v2_event_name_pin_options(p_restaurant uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform public.v2_floor_authorize(p_restaurant,'operate');
  if not coalesce(public.v2_mfa_session_allowed(),false) then raise insufficient_privilege; end if;
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled) then
    return '{"enabled":false,"signers":[]}';
  end if;
  return jsonb_build_object('enabled',true,'signers',(select coalesce(jsonb_agg(
    jsonb_build_object('id',id,'name',name,'admin',admin_pin,'digits',pin_digits) order by name,id),'[]')
    from unomesa_pin.signers where restaurant_id=p_restaurant));
end;
$$;

create or replace function public.v2_authorize_event_name(
  p_restaurant uuid,p_entity text,p_id uuid,p_before text,p_after text,p_signer uuid,p_pin text)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare old_name text; peer_id uuid; peer_name text; verified jsonb;
  session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
begin
  perform public.v2_floor_authorize(p_restaurant,'operate');
  if auth.uid() is null or not coalesce(public.v2_mfa_session_allowed(),false) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled) then return 'ok'; end if;
  if session_key is null or nullif(btrim(p_after),'') is null then return 'refresh'; end if;
  if p_entity='v2_quotes' then
    select q.client_name,r.id,r.client_name into old_name,peer_id,peer_name from public.v2_quotes q
    left join public.v2_reservations r on r.restaurant_id=q.restaurant_id and r.quote_id=q.id and r.deleted_at is null
    where q.restaurant_id=p_restaurant and q.id=p_id and q.deleted_at is null;
  elsif p_entity='v2_reservations' then
    select r.client_name,q.id,q.client_name into old_name,peer_id,peer_name from public.v2_reservations r
    left join public.v2_quotes q on q.restaurant_id=r.restaurant_id and q.id=r.quote_id and q.deleted_at is null
    where r.restaurant_id=p_restaurant and r.id=p_id and r.deleted_at is null;
  else return 'refresh';
  end if;
  if not found or unomesa_pin.name_hash(old_name)<>unomesa_pin.name_hash(p_before) then return 'refresh'; end if;
  verified:=unomesa_pin.verify_signer(p_restaurant,p_signer,p_pin,false);
  if verified->>'code'<>'ok' then return verified->>'code'; end if;
  delete from unomesa_pin.rename_receipts where expires_at<=clock_timestamp() and used_xid is null;
  insert into unomesa_pin.rename_receipts(restaurant_id,actor,session_id,entity,record_id,old_name_hash,new_name_hash,
    linked_id,linked_old_hash,signer_id,signer_name,expires_at)
  values(p_restaurant,auth.uid(),session_key,p_entity,p_id,unomesa_pin.name_hash(old_name),unomesa_pin.name_hash(p_after),
    peer_id,unomesa_pin.name_hash(peer_name),p_signer,verified->>'name',clock_timestamp()+interval '2 minutes')
  on conflict(restaurant_id,actor,session_id,entity,record_id) do update set
    old_name_hash=excluded.old_name_hash,new_name_hash=excluded.new_name_hash,linked_id=excluded.linked_id,
    linked_old_hash=excluded.linked_old_hash,signer_id=excluded.signer_id,signer_name=excluded.signer_name,
    expires_at=excluded.expires_at,used_xid=null;
  return 'ok';
end;
$$;

create or replace function unomesa_pin.guard_rename()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
  old_hash bytea:=unomesa_pin.name_hash(old.client_name); new_hash bytea:=unomesa_pin.name_hash(new.client_name);
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||old.restaurant_id,0));
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=old.restaurant_id and enabled) then return new; end if;
  if old.restaurant_id<>new.restaurant_id or old.id<>new.id then raise insufficient_privilege; end if;
  update unomesa_pin.rename_receipts set used_xid=txid_current()
    where restaurant_id=old.restaurant_id and actor=auth.uid() and session_id=session_key and entity=tg_table_name and record_id=old.id
      and used_xid is null and expires_at>clock_timestamp() and old_name_hash=old_hash and new_name_hash=new_hash;
  if found then return new; end if;
  -- The database's linked-event sync may change the other document in the same save.
  if exists(select 1 from unomesa_pin.rename_receipts where restaurant_id=old.restaurant_id and actor=auth.uid()
    and session_id=session_key and used_xid=txid_current() and entity<>tg_table_name and linked_id=old.id
    and linked_old_hash=old_hash and new_name_hash=new_hash
    and exists(select 1 from public.v2_reservations r where r.restaurant_id=old.restaurant_id and r.deleted_at is null
      and r.id=case when entity='v2_reservations' then record_id else linked_id end
      and r.quote_id=case when entity='v2_quotes' then record_id else linked_id end)) then return new; end if;
  raise exception 'PIN requerido para cambiar el nombre' using errcode='UM001',
    detail=jsonb_build_object('entity',tg_table_name,'id',old.id,'before',old.client_name,'after',new.client_name)::text;
end;
$$;

drop trigger if exists unomesa_guard_event_name on public.v2_reservations;
create trigger unomesa_guard_event_name before update on public.v2_reservations for each row
  when (btrim(old.client_name) is distinct from btrim(new.client_name)) execute function unomesa_pin.guard_rename();
drop trigger if exists unomesa_guard_event_name on public.v2_quotes;
create trigger unomesa_guard_event_name before update on public.v2_quotes for each row
  when (btrim(old.client_name) is distinct from btrim(new.client_name)) execute function unomesa_pin.guard_rename();

create or replace function unomesa_pin.stamp_rename()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  select signer_id,signer_name into new.rename_authorizer_id,new.rename_authorizer_name
  from unomesa_pin.rename_receipts where restaurant_id=new.restaurant_id and actor=new.changed_by and used_xid=txid_current()
    and new_name_hash=unomesa_pin.name_hash(new.new_data->>'client_name')
    and ((entity=new.table_name and record_id=new.record_id and old_name_hash=unomesa_pin.name_hash(new.old_data->>'client_name'))
      or (entity<>new.table_name and linked_id=new.record_id and linked_old_hash=unomesa_pin.name_hash(new.old_data->>'client_name')))
  limit 1;
  return new;
end;
$$;
drop trigger if exists unomesa_stamp_event_name on public.v2_audit_log;
create trigger unomesa_stamp_event_name before insert on public.v2_audit_log for each row
  when (new.table_name in ('v2_quotes','v2_reservations') and new.old_data is not null and new.new_data is not null
    and (new.old_data->>'client_name') is distinct from (new.new_data->>'client_name')) execute function unomesa_pin.stamp_rename();

-- Remove the spent receipt after linked writes and audit entries have completed.
create or replace function unomesa_pin.discard_spent_rename()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  delete from unomesa_pin.rename_receipts where restaurant_id=new.restaurant_id and actor=new.actor and session_id=new.session_id
    and entity=new.entity and record_id=new.record_id and used_xid=new.used_xid;
  return null;
end;
$$;
drop trigger if exists unomesa_discard_spent_rename on unomesa_pin.rename_receipts;
create constraint trigger unomesa_discard_spent_rename after update on unomesa_pin.rename_receipts
  deferrable initially deferred for each row when (new.used_xid is not null) execute function unomesa_pin.discard_spent_rename();

-- Resetting a signer or disabling protection also revokes unspent approvals.
create or replace function unomesa_pin.revoke_rename_receipts()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_table_name='signers' then
    delete from unomesa_pin.rename_receipts where restaurant_id=old.restaurant_id and signer_id=old.id and used_xid is null;
  else
    delete from unomesa_pin.rename_receipts where restaurant_id=old.restaurant_id and used_xid is null;
  end if;
  return null;
end;
$$;
drop trigger if exists unomesa_revoke_renames on unomesa_pin.signers;
create trigger unomesa_revoke_renames after update of pin_hash on unomesa_pin.signers
  for each row when (old.pin_hash is distinct from new.pin_hash) execute function unomesa_pin.revoke_rename_receipts();
drop trigger if exists unomesa_revoke_renames on unomesa_pin.policy;
create trigger unomesa_revoke_renames after update of enabled on unomesa_pin.policy
  for each row when (old.enabled and not new.enabled) execute function unomesa_pin.revoke_rename_receipts();
revoke all on function unomesa_pin.revoke_rename_receipts() from public,anon,authenticated;

revoke all on function unomesa_pin.guard_rename(),unomesa_pin.stamp_rename(),unomesa_pin.discard_spent_rename() from public,anon,authenticated;
revoke all on function public.v2_event_name_pin_options(uuid),public.v2_authorize_event_name(uuid,text,uuid,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.v2_event_name_pin_options(uuid),public.v2_authorize_event_name(uuid,text,uuid,text,text,uuid,text) to authenticated;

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
   select h.id,h.table_name,h.entity_key as entity_id,h.action,h.changed_by,h.actor_name,h.actor_role,h.changed_at,h.rename_authorizer_name,h.deletion_name,h.deletion_reason,h.deletion_device,(h.deletion_authorizer_id is not null) as deletion_pin_verified,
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
