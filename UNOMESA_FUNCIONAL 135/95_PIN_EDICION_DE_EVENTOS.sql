-- UnoMesa 101. Aplicar después del SQL 94.
begin;
set local lock_timeout = '5s';
do $$ begin
 if to_regprocedure('public.v2_save_manager_deletion_permissions(uuid,uuid,boolean,boolean,text,text)') is null then
   raise exception 'Ejecute primero el SQL 94 de permisos de eliminación.';
 end if;
end $$;

alter table unomesa_pin.signers add column if not exists edit_rights text[]
  check (edit_rights <@ array['client','date','deposit']::text[] and array_position(edit_rights,null) is null);
alter table unomesa_pin.rename_receipts
  add column if not exists old_fields jsonb,
  add column if not exists new_fields jsonb,
  add column if not exists linked_fields jsonb;

create or replace function unomesa_pin.rights(s unomesa_pin.signers) returns text[]
language sql immutable set search_path=pg_catalog as $$
 select coalesce(s.edit_rights,case when s.admin_pin then array['client','date','deposit'] else array['client'] end);
$$;

create or replace function public.v2_save_person_pin_permissions(p_restaurant uuid,p_signer uuid,p_name text,p_admin boolean,
 p_pin text,p_edit_rights text[],p_without_deposit boolean,p_with_deposit boolean)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare target uuid:=p_signer; result text;
begin
 if not unomesa_pin.allowed(p_restaurant,true) then raise insufficient_privilege; end if;
 if p_edit_rights is null or not (p_edit_rights <@ array['client','date','deposit']) or array_position(p_edit_rights,null) is not null
   or p_without_deposit is null or p_with_deposit is null then return 'refresh'; end if;
 perform pg_advisory_xact_lock(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 if target is null then
   result:=unomesa_pin.configure(p_restaurant,'add',null,p_name,p_admin,p_pin);
   if result<>'ok' then return result; end if;
   select id into strict target from unomesa_pin.signers where restaurant_id=p_restaurant
     and name=regexp_replace(p_name,'^[[:space:]]+|[[:space:]]+$','','g');
 end if;
 update unomesa_pin.signers set edit_rights=p_edit_rights,delete_without_deposit=p_without_deposit,delete_with_deposit=p_with_deposit
   where restaurant_id=p_restaurant and id=target;
 if not found then return 'refresh'; end if;
 return 'ok';
end $$;

create or replace function unomesa_pin.edit_options(r uuid) returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object('enabled',exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled),
 'signers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'admin',s.admin_pin,'digits',s.pin_digits,
   'edit_rights',unomesa_pin.rights(s),'delete_without_deposit',s.admin_pin or s.delete_without_deposit,
   'delete_with_deposit',s.admin_pin or s.delete_with_deposit) order by s.name,s.id)
 from unomesa_pin.signers s where s.restaurant_id=r),'[]'::jsonb));
$$;

create or replace function unomesa_pin.options(r uuid) returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not unomesa_pin.allowed(r,false) then raise insufficient_privilege; end if;
 if not unomesa_pin.allowed(r,true) and not exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled) then
   return '{"enabled":false,"signers":[]}'; end if;
 return unomesa_pin.edit_options(r);
end $$;
create or replace function public.v2_event_name_pin_options(p_restaurant uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform public.v2_floor_authorize(p_restaurant,'operate');
 if auth.uid() is null or not coalesce(public.v2_mfa_session_allowed(),false) then raise insufficient_privilege; end if;
 if not exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled) then return '{"enabled":false,"signers":[]}'; end if;
 return unomesa_pin.edit_options(p_restaurant);
end $$;

-- Normalize only fields editable in a saved event. Each receipt binds exact old and new values.
create or replace function unomesa_pin.fields(row_data jsonb) returns jsonb language sql immutable set search_path=pg_catalog as $$
 select jsonb_build_object('client_name',btrim(coalesce(row_data->>'client_name','')),'client_id',row_data->'client_id',
   'event_date',row_data->'event_date','deposit',coalesce((row_data->>'deposit')::numeric,0),
   'payment_method',case when coalesce((row_data->>'deposit')::numeric,0)=0 then '' else btrim(coalesce(row_data->>'payment_method','')) end);
$$;
create or replace function unomesa_pin.delta(a jsonb,b jsonb) returns jsonb language sql immutable set search_path=pg_catalog as $$
 select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(b) where value is distinct from a->key;
$$;
create or replace function unomesa_pin.required(fields jsonb) returns text[] language sql immutable set search_path=pg_catalog as $$
 select array_remove(array[case when fields ?| array['client_name','client_id'] then 'client' end,
   case when fields ? 'event_date' then 'date' end,case when fields ?| array['deposit','payment_method'] then 'deposit' end],null);
$$;

create or replace function public.v2_authorize_event_edit(p_restaurant uuid,p_entity text,p_id uuid,p_before jsonb,p_after jsonb,
 p_signer uuid,p_pin text,p_client jsonb default null) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare prior jsonb; peer jsonb; curr jsonb; target jsonb; changed jsonb; verified jsonb; rights text[]; client uuid;
 session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
begin
 perform public.v2_floor_authorize(p_restaurant,'operate');
 if auth.uid() is null or not coalesce(public.v2_mfa_session_allowed(),false) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 if not exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled) then return '{"code":"ok"}'; end if;
 if session_key is null or jsonb_typeof(p_before) is distinct from 'object' or jsonb_typeof(p_after) is distinct from 'object' then return '{"code":"refresh"}'; end if;
 if p_entity='v2_quotes' then
   select to_jsonb(q),to_jsonb(r) into prior,peer from public.v2_quotes q left join public.v2_reservations r
     on r.restaurant_id=q.restaurant_id and r.quote_id=q.id and r.deleted_at is null
     where q.restaurant_id=p_restaurant and q.id=p_id and q.deleted_at is null;
 elsif p_entity='v2_reservations' then
   select to_jsonb(r),to_jsonb(q) into prior,peer from public.v2_reservations r left join public.v2_quotes q
     on q.restaurant_id=r.restaurant_id and q.id=r.quote_id and q.deleted_at is null
     where r.restaurant_id=p_restaurant and r.id=p_id and r.deleted_at is null;
 else return '{"code":"refresh"}'; end if;
 if prior is null then return '{"code":"refresh"}'; end if;
 curr:=unomesa_pin.fields(prior);
 if not curr @> p_before or exists(select 1 from jsonb_object_keys(p_after) k where not (p_before ? k)) then return '{"code":"refresh"}'; end if;
 target:=unomesa_pin.fields(curr||p_after); changed:=unomesa_pin.delta(curr,target);
 select unomesa_pin.rights(s) into rights from unomesa_pin.signers s where s.id=p_signer and s.restaurant_id=p_restaurant for update;
 if rights is null or not (unomesa_pin.required(changed) <@ rights) or (p_client is not null and not ('client'=any(rights))) then
   return '{"code":"edit_not_allowed"}'; end if;
 verified:=unomesa_pin.verify_signer(p_restaurant,p_signer,p_pin,false);
 if verified->>'code'<>'ok' then return verified; end if;
 if p_client is not null then
   client:=public.v2_find_or_create_client(p_restaurant_id=>p_restaurant,p_name=>target->>'client_name',
     p_phone=>coalesce(p_client->>'phone',''),p_email=>coalesce(p_client->>'email',''));
   target:=jsonb_set(target,'{client_id}',to_jsonb(client)); changed:=unomesa_pin.delta(curr,target);
 end if;
 delete from unomesa_pin.rename_receipts where expires_at<=clock_timestamp() and used_xid is null;
 if changed<>'{}'::jsonb then
   insert into unomesa_pin.rename_receipts(restaurant_id,actor,session_id,entity,record_id,old_name_hash,new_name_hash,linked_id,
     linked_old_hash,signer_id,signer_name,expires_at,old_fields,new_fields,linked_fields)
   values(p_restaurant,auth.uid(),session_key,p_entity,p_id,unomesa_pin.name_hash(curr->>'client_name'),unomesa_pin.name_hash(target->>'client_name'),
     (peer->>'id')::uuid,unomesa_pin.name_hash(peer->>'client_name'),p_signer,verified->>'name',clock_timestamp()+interval '2 minutes',
     unomesa_pin.delta(target,curr),changed,unomesa_pin.fields(peer))
   on conflict(restaurant_id,actor,session_id,entity,record_id) do update set old_name_hash=excluded.old_name_hash,new_name_hash=excluded.new_name_hash,
     linked_id=excluded.linked_id,linked_old_hash=excluded.linked_old_hash,signer_id=excluded.signer_id,signer_name=excluded.signer_name,
     expires_at=excluded.expires_at,used_xid=null,old_fields=excluded.old_fields,new_fields=excluded.new_fields,linked_fields=excluded.linked_fields;
 end if;
 return jsonb_build_object('code','ok','client_id',client);
end $$;

create or replace function public.v2_authorize_event_name(p_restaurant uuid,p_entity text,p_id uuid,p_before text,p_after text,p_signer uuid,p_pin text)
returns text language sql security invoker set search_path=pg_catalog as $$
 select public.v2_authorize_event_edit(p_restaurant,p_entity,p_id,jsonb_build_object('client_name',btrim(coalesce(p_before,''))),
   jsonb_build_object('client_name',btrim(coalesce(p_after,''))),p_signer,p_pin)->>'code';
$$;

create or replace function unomesa_pin.guard_event_edit() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare old_values jsonb:=unomesa_pin.fields(to_jsonb(old)); new_values jsonb:=unomesa_pin.fields(to_jsonb(new));
 changed jsonb:=unomesa_pin.delta(old_values,new_values); prior jsonb:=unomesa_pin.delta(new_values,old_values);
 session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
begin
 if changed='{}'::jsonb then return new; end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||old.restaurant_id,0));
 if not exists(select 1 from unomesa_pin.policy where restaurant_id=old.restaurant_id and enabled) then return new; end if;
 if old.restaurant_id is distinct from new.restaurant_id or old.id is distinct from new.id then raise insufficient_privilege; end if;
 update unomesa_pin.rename_receipts set used_xid=txid_current() where restaurant_id=old.restaurant_id and actor=auth.uid()
   and session_id=session_key and entity=tg_table_name and record_id=old.id and used_xid is null and expires_at>clock_timestamp()
   and old_fields=prior and new_fields=changed;
 if found then return new; end if;
 if exists(select 1 from unomesa_pin.rename_receipts t where t.restaurant_id=old.restaurant_id and t.actor=auth.uid() and t.session_id=session_key
    and t.used_xid=txid_current() and t.entity<>tg_table_name and t.linked_id=old.id and t.new_fields @> changed and t.linked_fields @> prior
    and exists(select 1 from public.v2_reservations r where r.restaurant_id=old.restaurant_id and r.deleted_at is null
      and r.id=case when t.entity='v2_reservations' then t.record_id else t.linked_id end
      and r.quote_id=case when t.entity='v2_quotes' then t.record_id else t.linked_id end)) then return new; end if;
 if changed - 'client_name'='{}'::jsonb then
   raise exception 'PIN requerido para cambiar el nombre' using errcode='UM001',
      detail=jsonb_build_object('entity',tg_table_name,'id',old.id,'before',old_values->'client_name','after',new_values->'client_name')::text;
 end if;
 raise exception 'PIN requerido para modificar el evento' using errcode='UM002',
    detail=jsonb_build_object('entity',tg_table_name,'id',old.id,'before',prior,'after',changed)::text;
end $$;
drop trigger if exists unomesa_guard_event_name on public.v2_quotes;
drop trigger if exists unomesa_guard_event_name on public.v2_reservations;
drop trigger if exists unomesa_guard_event_edit on public.v2_quotes;
drop trigger if exists unomesa_guard_event_edit on public.v2_reservations;
create trigger unomesa_guard_event_edit before update on public.v2_quotes
 for each row when ((old.client_name,old.client_id,old.event_date,old.deposit,old.payment_method) is distinct from
   (new.client_name,new.client_id,new.event_date,new.deposit,new.payment_method)) execute function unomesa_pin.guard_event_edit();
create trigger unomesa_guard_event_edit before update on public.v2_reservations
 for each row when ((old.client_name,old.client_id,old.event_date,old.deposit,old.payment_method) is distinct from
   (new.client_name,new.client_id,new.event_date,new.deposit,new.payment_method)) execute function unomesa_pin.guard_event_edit();

create or replace function unomesa_pin.stamp_rename() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare edits jsonb:=unomesa_pin.delta(unomesa_pin.fields(new.old_data::jsonb),unomesa_pin.fields(new.new_data::jsonb));
begin
 if edits='{}'::jsonb then return new; end if;
 select signer_id,signer_name into new.rename_authorizer_id,new.rename_authorizer_name from unomesa_pin.rename_receipts
 where restaurant_id=new.restaurant_id and actor=new.changed_by and used_xid=txid_current() and new_fields @> edits
   and ((entity=new.table_name and record_id=new.record_id) or (entity<>new.table_name and linked_id=new.record_id)) limit 1;
 return new;
end $$;
drop trigger if exists unomesa_stamp_event_name on public.v2_audit_log;
create trigger unomesa_stamp_event_name before insert on public.v2_audit_log for each row when
 (new.table_name in ('v2_reservations','v2_quotes') and new.old_data is not null and new.new_data is not null)
 execute function unomesa_pin.stamp_rename();
drop trigger if exists unomesa_revoke_edit_permissions on unomesa_pin.signers;
create trigger unomesa_revoke_edit_permissions after update of edit_rights on unomesa_pin.signers
 for each row when (old.edit_rights is distinct from new.edit_rights) execute function unomesa_pin.revoke_rename_receipts();

revoke all on function unomesa_pin.rights(unomesa_pin.signers),unomesa_pin.edit_options(uuid),unomesa_pin.fields(jsonb),
 unomesa_pin.delta(jsonb,jsonb),unomesa_pin.required(jsonb),unomesa_pin.guard_event_edit() from public,anon,authenticated;
revoke all on function public.v2_save_person_pin_permissions(uuid,uuid,text,boolean,text,text[],boolean,boolean),
 public.v2_authorize_event_edit(uuid,text,uuid,jsonb,jsonb,uuid,text,jsonb) from public,anon;
grant execute on function public.v2_save_person_pin_permissions(uuid,uuid,text,boolean,text,text[],boolean,boolean),
 public.v2_authorize_event_edit(uuid,text,uuid,jsonb,jsonb,uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
