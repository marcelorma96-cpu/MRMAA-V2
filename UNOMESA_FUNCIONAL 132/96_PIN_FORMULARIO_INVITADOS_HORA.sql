-- UnoMesa 102. Ejecutar después de 95_PIN_EDICION_DE_EVENTOS.sql.
-- No cambia los PIN existentes. La protección del formulario completo inicia apagada.
begin;
set local lock_timeout='5s';
do $$ begin
 if to_regprocedure('public.v2_authorize_event_edit(uuid,text,uuid,jsonb,jsonb,uuid,text,jsonb)') is null then
   raise exception 'Ejecute primero el SQL 95 de edición de eventos.';
 end if;
end $$;

alter table unomesa_pin.policy add column if not exists protect_form boolean not null default false;
alter table unomesa_pin.rename_receipts add column if not exists form_token uuid;
alter table unomesa_pin.signers drop constraint if exists signers_edit_rights_check;
alter table unomesa_pin.signers add constraint signers_edit_rights_check
 check (edit_rights <@ array['client','date','deposit','guests','time','all']::text[] and array_position(edit_rights,null) is null);

create or replace function unomesa_pin.rights(s unomesa_pin.signers) returns text[]
language sql immutable set search_path=pg_catalog as $$
 select case when 'all'=any(s.edit_rights) then array['all','client','date','time','guests','deposit']
   else coalesce(s.edit_rights,case when s.admin_pin then array['client','date','deposit'] else array['client'] end) end;
$$;

-- An administrator can always return to field-by-field authorization.
create or replace function public.v2_set_event_form_pin(p_restaurant uuid,p_protect boolean)
returns text language plpgsql security definer set search_path=pg_catalog as $$
begin
 if not unomesa_pin.allowed(p_restaurant,true) or p_protect is null then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 if p_protect and not exists(select 1 from unomesa_pin.signers where restaurant_id=p_restaurant and 'all'=any(edit_rights))
   then return 'need_full'; end if;
 update unomesa_pin.policy set protect_form=p_protect where restaurant_id=p_restaurant and enabled;
 if not found then return 'refresh'; end if;
 return 'ok';
end $$;

drop trigger if exists unomesa_mode_revokes_edit on unomesa_pin.policy;
create trigger unomesa_mode_revokes_edit after update of protect_form on unomesa_pin.policy
 for each row when (old.protect_form is distinct from new.protect_form) execute function unomesa_pin.revoke_rename_receipts();
create or replace function unomesa_pin.preserve_full_signer() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if tg_table_name='policy' then
   if not new.enabled then new.protect_form:=false; end if;
   return new;
 end if;
 if tg_op='UPDATE' and 'all'=any(new.edit_rights) then return new; end if;
 if 'all'=any(old.edit_rights) and exists(select 1 from unomesa_pin.policy where restaurant_id=old.restaurant_id and enabled and protect_form)
   and exists(select 1 from public.v2_restaurants where id=old.restaurant_id)
   and not exists(select 1 from unomesa_pin.signers where restaurant_id=old.restaurant_id and id<>old.id and 'all'=any(edit_rights)) then
   raise exception 'PIN_LAST_FULL' using errcode='UM004';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
drop trigger if exists unomesa_last_full_pin on unomesa_pin.signers;
create trigger unomesa_last_full_pin before update of edit_rights or delete on unomesa_pin.signers for each row execute function unomesa_pin.preserve_full_signer();
drop trigger if exists unomesa_reset_form_mode on unomesa_pin.policy;
create trigger unomesa_reset_form_mode before update of enabled on unomesa_pin.policy for each row execute function unomesa_pin.preserve_full_signer();

create or replace function public.v2_save_person_pin_permissions(p_restaurant uuid,p_signer uuid,p_name text,p_admin boolean,
 p_pin text,p_edit_rights text[],p_without_deposit boolean,p_with_deposit boolean)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare target uuid:=p_signer; result text;
begin
 if not unomesa_pin.allowed(p_restaurant,true) then raise insufficient_privilege; end if;
 if p_edit_rights is null or not (p_edit_rights <@ array['client','date','deposit','guests','time','all']) or array_position(p_edit_rights,null) is not null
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
 'protect_form',exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled and protect_form),
 'signers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'admin',s.admin_pin,'digits',s.pin_digits,
   'edit_rights',unomesa_pin.rights(s),'delete_without_deposit',s.admin_pin or s.delete_without_deposit,
   'delete_with_deposit',s.admin_pin or s.delete_with_deposit) order by s.name,s.id)
 from unomesa_pin.signers s where s.restaurant_id=r),'[]'::jsonb));
$$;

create or replace function unomesa_pin.fields(row_data jsonb) returns jsonb language sql immutable set search_path=pg_catalog as $$
 select jsonb_build_object('client_name',btrim(coalesce(row_data->>'client_name','')),'client_id',row_data->'client_id',
   'event_date',row_data->'event_date','guests',coalesce((row_data->>'guests')::integer,0),
   'event_time',split_part(nullif(row_data->>'event_time','')::time::text,'.',1),'deposit',coalesce((row_data->>'deposit')::numeric,0),
   'payment_method',case when coalesce((row_data->>'deposit')::numeric,0)=0 then '' else btrim(coalesce(row_data->>'payment_method','')) end);
$$;
create or replace function unomesa_pin.required(fields jsonb) returns text[] language sql immutable set search_path=pg_catalog as $$
 select array_remove(array[case when fields ?| array['client_name','client_id'] then 'client' end,
   case when fields ? 'event_date' then 'date' end,case when fields ? 'guests' then 'guests' end,
   case when fields ? 'event_time' then 'time' end,case when fields ?| array['deposit','payment_method'] then 'deposit' end],null);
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
 if exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and protect_form) then return '{"code":"refresh"}'; end if;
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
   on conflict(restaurant_id,actor,session_id,entity,record_id) do update set form_token=null,old_name_hash=excluded.old_name_hash,new_name_hash=excluded.new_name_hash,
     linked_id=excluded.linked_id,linked_old_hash=excluded.linked_old_hash,signer_id=excluded.signer_id,signer_name=excluded.signer_name,
     expires_at=excluded.expires_at,used_xid=null,old_fields=excluded.old_fields,new_fields=excluded.new_fields,linked_fields=excluded.linked_fields;
 end if;
 return jsonb_build_object('code','ok','client_id',client);
end $$;


-- Proof is usable once by the same login, restaurant and record. No PIN is kept in the browser.
create or replace function public.v2_open_event_edit(p_restaurant uuid,p_entity text,p_id uuid,p_signer uuid,p_pin text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
 verified jsonb; token uuid:=gen_random_uuid(); peer uuid;
begin
 perform public.v2_floor_authorize(p_restaurant,'operate');
 if auth.uid() is null or not coalesce(public.v2_mfa_session_allowed(),false) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 if nullif(session_key,'') is null or not exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled and protect_form)
   then return '{"code":"refresh"}'; end if;
 if p_entity='v2_quotes' then
   select r.id into peer from public.v2_quotes q left join public.v2_reservations r on r.restaurant_id=q.restaurant_id and r.quote_id=q.id and r.deleted_at is null
     where q.id=p_id and q.restaurant_id=p_restaurant and q.deleted_at is null;
 elsif p_entity='v2_reservations' then
   select quote_id into peer from public.v2_reservations where restaurant_id=p_restaurant and id=p_id and deleted_at is null;
 else return '{"code":"refresh"}'; end if;
 if not found then return '{"code":"refresh"}'; end if;
 if not exists(select 1 from unomesa_pin.signers where id=p_signer and restaurant_id=p_restaurant and 'all'=any(edit_rights))
   then return '{"code":"edit_not_allowed"}'; end if;
 verified:=unomesa_pin.verify_signer(p_restaurant,p_signer,p_pin,false);
 if verified->>'code'<>'ok' then return verified; end if;
 delete from unomesa_pin.rename_receipts where expires_at<=clock_timestamp() and used_xid is null;
 insert into unomesa_pin.rename_receipts(restaurant_id,actor,session_id,entity,record_id,old_name_hash,new_name_hash,linked_id,
      signer_id,signer_name,expires_at,form_token)
 values(p_restaurant,auth.uid(),session_key,p_entity,p_id,unomesa_pin.name_hash(''),unomesa_pin.name_hash(''),peer,
      p_signer,verified->>'name',clock_timestamp()+interval '30 minutes',token)
 on conflict(restaurant_id,actor,session_id,entity,record_id) do update set form_token=excluded.form_token,
     expires_at=excluded.expires_at,used_xid=null,linked_id=excluded.linked_id,signer_id=excluded.signer_id,signer_name=excluded.signer_name,
     old_fields=null,new_fields=null,linked_fields=null;
 return jsonb_build_object('code','ok','token',token);
end $$;

-- The original save routines still enforce permissions, table conflicts, linking and totals.
-- Grant consumption rolls back together with the update on any error.
create or replace function public.v2_save_approved_event(p_restaurant uuid,p_entity text,p_id uuid,p_token uuid,
 p_payload jsonb,p_floor jsonb,p_items jsonb default null,p_action text default 'edit',p_related uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
begin
 perform public.v2_floor_authorize(p_restaurant,'operate');
 if auth.uid() is null or not coalesce(public.v2_mfa_session_allowed(),false) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 update unomesa_pin.rename_receipts t set used_xid=txid_current()
 where t.restaurant_id=p_restaurant and t.actor=auth.uid() and t.session_id=session_key and t.entity=p_entity
   and t.record_id=p_id and t.form_token=p_token and t.used_xid is null and t.expires_at>clock_timestamp()
   and exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled and protect_form)
   and exists(select 1 from unomesa_pin.signers where id=t.signer_id and restaurant_id=p_restaurant and 'all'=any(edit_rights));
 if not found then raise exception 'PIN_FORM_REQUIRED' using errcode='UM003'; end if;
 if p_entity='v2_reservations' and p_action='edit' then
   return public.v2_floor_save_reservation(p_restaurant,p_id,false,p_payload,p_floor);
 elsif p_entity='v2_quotes' and p_action='edit' then
   return public.v2_floor_save_quote(p_restaurant,p_id,null,p_payload,p_items,null,p_floor);
 elsif p_entity='v2_reservations' and p_action='create_quote' and p_related is not null then
   return public.v2_floor_save_quote(p_restaurant,null,p_related,p_payload,p_items,p_id,p_floor);
 elsif p_entity='v2_reservations' and p_action='link' and p_related is not null and p_payload->>'expected' is not null then
   update unomesa_pin.rename_receipts set linked_id=p_related where form_token=p_token and used_xid=txid_current();
   return public.v2_review_event_link(p_restaurant,p_id,p_related,p_payload->>'expected',
     (p_payload->>'conflict')::boolean,(p_payload->>'extra')::boolean);
 end if;
 raise insufficient_privilege;
end $$;

create or replace function unomesa_pin.form_ok(r uuid,ent text,rec uuid) returns boolean
language sql volatile security definer set search_path=pg_catalog as $$
 select exists(select 1 from unomesa_pin.rename_receipts t where t.restaurant_id=r and t.actor=auth.uid()
   and t.session_id=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id'
   and t.used_xid=txid_current() and t.form_token is not null
   and ((t.entity=ent and t.record_id=rec) or (t.entity<>ent and t.linked_id=rec)));
$$;

-- Only event form fields. Trash, reminders and automatic quote conversion retain their own controls.
create or replace function unomesa_pin.form_values(d jsonb,ent text) returns jsonb language sql immutable set search_path=pg_catalog as $$
 select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(d)
 where key=any(array['client_name','client_id','client_phone','client_email','phone','event_date','event_time','guests',
  'area','area_id','area_ids','area_duration_minutes','menu','deposit','payment_method','notes','internal_notes','customer_note',
  'custom_fields','adjustments','discount_pct','tip_pct','subtotal','total','balance'])
 or (ent='v2_reservations' and key='status');
$$;
create or replace function unomesa_pin.guard_event_edit() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare old_values jsonb:=unomesa_pin.fields(to_jsonb(old)); new_values jsonb:=unomesa_pin.fields(to_jsonb(new));
 changed jsonb:=unomesa_pin.delta(old_values,new_values); prior jsonb:=unomesa_pin.delta(new_values,old_values);
 session_key text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||old.restaurant_id,0));
 if not exists(select 1 from unomesa_pin.policy where restaurant_id=old.restaurant_id and enabled) then return new; end if;
 if old.restaurant_id is distinct from new.restaurant_id or old.id is distinct from new.id then raise insufficient_privilege; end if;
 if tg_table_name='v2_quotes' and old.id::text=current_setting('unomesa.new_quote',true) then return new; end if;
 if exists(select 1 from unomesa_pin.policy where restaurant_id=old.restaurant_id and protect_form) then
   if unomesa_pin.form_values(to_jsonb(old),tg_table_name) is distinct from unomesa_pin.form_values(to_jsonb(new),tg_table_name)
      and not unomesa_pin.form_ok(old.restaurant_id,tg_table_name,old.id) then
     raise exception 'PIN_FORM_REQUIRED' using errcode='UM003';
   end if;
   return new;
 end if;
 if changed='{}'::jsonb then return new; end if;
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

drop trigger if exists unomesa_guard_event_edit on public.v2_quotes;
drop trigger if exists unomesa_guard_event_edit on public.v2_reservations;
create trigger unomesa_guard_event_edit before update on public.v2_quotes
 for each row execute function unomesa_pin.guard_event_edit();
create trigger unomesa_guard_event_edit before update on public.v2_reservations
 for each row execute function unomesa_pin.guard_event_edit();

-- Recognize quotes inserted by this very transaction, including their first line items.
create or replace function unomesa_pin.new_quote() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if exists(select 1 from unomesa_pin.policy where restaurant_id=new.restaurant_id and enabled) then
   perform set_config('unomesa.new_quote',new.id::text,true);
 end if;
 return new;
end $$;
drop trigger if exists unomesa_new_quote_pin on public.v2_quotes;
create trigger unomesa_new_quote_pin after insert on public.v2_quotes for each row execute function unomesa_pin.new_quote();
create or replace function unomesa_pin.guard_item() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare q uuid; r uuid;
begin
 if tg_op='UPDATE' and old.quote_id is distinct from new.quote_id and exists(
    select 1 from public.v2_quotes v join unomesa_pin.policy p using(restaurant_id)
    where v.id in (old.quote_id,new.quote_id) and p.enabled and p.protect_form) then raise insufficient_privilege; end if;
 q:=case when tg_op='DELETE' then old.quote_id else new.quote_id end;
 select restaurant_id into r from public.v2_quotes where id=q and deleted_at is null;
 if r is not null and exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled and protect_form)
   and q::text is distinct from current_setting('unomesa.new_quote',true)
   and not unomesa_pin.form_ok(r,'v2_quotes',q) then raise exception 'PIN_FORM_REQUIRED' using errcode='UM003'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
drop trigger if exists unomesa_guard_pin_items on public.v2_quote_items;
create trigger unomesa_guard_pin_items before insert or update or delete on public.v2_quote_items
 for each row execute function unomesa_pin.guard_item();

create or replace function unomesa_pin.stamp_rename() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare edits jsonb:=unomesa_pin.delta(unomesa_pin.fields(new.old_data::jsonb),unomesa_pin.fields(new.new_data::jsonb));
begin
 select signer_id,signer_name into new.rename_authorizer_id,new.rename_authorizer_name from unomesa_pin.rename_receipts
 where restaurant_id=new.restaurant_id and actor=new.changed_by and used_xid=txid_current() and form_token is not null
   and ((entity=new.table_name and record_id=new.record_id) or (entity<>new.table_name and linked_id=new.record_id)) limit 1;
 if found then return new; end if;
 if edits='{}'::jsonb then return new; end if;
 select signer_id,signer_name into new.rename_authorizer_id,new.rename_authorizer_name from unomesa_pin.rename_receipts
 where restaurant_id=new.restaurant_id and actor=new.changed_by and used_xid=txid_current() and new_fields @> edits
   and ((entity=new.table_name and record_id=new.record_id) or (entity<>new.table_name and linked_id=new.record_id)) limit 1;
 return new;
end $$;

revoke all on function unomesa_pin.new_quote(),unomesa_pin.guard_item(),unomesa_pin.preserve_full_signer(),
 unomesa_pin.form_ok(uuid,text,uuid),unomesa_pin.form_values(jsonb,text) from public,anon,authenticated;
revoke all on function public.v2_set_event_form_pin(uuid,boolean),public.v2_open_event_edit(uuid,text,uuid,uuid,text),
 public.v2_save_approved_event(uuid,text,uuid,uuid,jsonb,jsonb,jsonb,text,uuid) from public,anon;
grant execute on function public.v2_set_event_form_pin(uuid,boolean),public.v2_open_event_edit(uuid,text,uuid,uuid,text),
 public.v2_save_approved_event(uuid,text,uuid,uuid,jsonb,jsonb,jsonb,text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
