-- UnoMesa 103 · Ejecutar completo después del SQL 96. Área comienza desactivada.
-- Los permisos personales se conservan al apagar y volver a encender cada sección.
begin;
set local lock_timeout='5s';
do $$ begin
 if to_regprocedure('public.v2_set_event_form_pin(uuid,boolean)') is null then
   raise exception 'Ejecute primero el SQL 96 de protección del formulario.';
 end if;
end $$;

alter table unomesa_pin.policy add column if not exists protected_sections text[] not null
 default array['client','date','time','guests','deposit','delete_free','delete_paid']::text[];
alter table unomesa_pin.policy drop constraint if exists policy_valid_sections;
alter table unomesa_pin.policy add constraint policy_valid_sections check (
 protected_sections <@ array['client','date','time','guests','area','deposit','delete_free','delete_paid']::text[]
 and array_position(protected_sections,null) is null);
drop trigger if exists unomesa_sections_revoke on unomesa_pin.policy;
create trigger unomesa_sections_revoke after update of protected_sections on unomesa_pin.policy
 for each row when (old.protected_sections is distinct from new.protected_sections) execute function unomesa_pin.revoke_rename_receipts();

create or replace function unomesa_pin.sections(r uuid) returns text[] language sql stable security definer set search_path=pg_catalog as $$
 select coalesce((select protected_sections from unomesa_pin.policy where restaurant_id=r),
    array['client','date','time','guests','deposit','delete_free','delete_paid']::text[]);
$$;
-- Keep individual permissions separate from the ability to open the whole form.
-- Existing full-form signers retain their five original fields. Area is a new grant.
alter table unomesa_pin.signers add column if not exists field_grants text[];
create or replace function unomesa_pin.section_rights(s unomesa_pin.signers) returns text[]
language sql immutable set search_path=pg_catalog as $$
 select case when 'all'=any(s.edit_rights) then coalesce(s.field_grants,array['client','date','time','guests','deposit']::text[])
   else coalesce(s.edit_rights,case when s.admin_pin then array['client','date','deposit'] else array['client'] end) end;
$$;
drop trigger if exists unomesa_revoke_field_grants on unomesa_pin.signers;
create trigger unomesa_revoke_field_grants after update of field_grants on unomesa_pin.signers
 for each row when (old.field_grants is distinct from new.field_grants) execute function unomesa_pin.revoke_rename_receipts();

-- Changing one switch never replaces another administrator's changes to a different switch.
create or replace function public.v2_set_pin_section(p_restaurant uuid,p_section text,p_enabled boolean,p_first uuid default null)
returns text language plpgsql security definer set search_path=pg_catalog as $$
begin
 if not unomesa_pin.allowed(p_restaurant,true) then raise insufficient_privilege; end if;
 if p_enabled is null or p_section is null or p_section not in ('client','date','time','guests','area','deposit','delete_free','delete_paid','all') then return 'refresh'; end if;
 perform pg_advisory_xact_lock(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 if p_section='all' then
   if not exists(select 1 from unomesa_pin.policy where restaurant_id=p_restaurant and enabled) then return 'refresh'; end if;
   if p_enabled and not exists(select 1 from unomesa_pin.signers where restaurant_id=p_restaurant and 'all'=any(edit_rights)) then
     if p_first is null then return 'need_full'; end if;
     update unomesa_pin.signers s set field_grants=unomesa_pin.section_rights(s),edit_rights=array['all'] where restaurant_id=p_restaurant and id=p_first;
     if not found then return 'refresh'; end if;
   end if;
   return public.v2_set_event_form_pin(p_restaurant,p_enabled);
 end if;
 insert into unomesa_pin.policy(restaurant_id) values(p_restaurant) on conflict(restaurant_id) do nothing;
 update unomesa_pin.policy set protected_sections=case when p_enabled then array_append(protected_sections,p_section)
   else array_remove(protected_sections,p_section) end
   where restaurant_id=p_restaurant and (p_section=any(protected_sections)) is distinct from p_enabled
   and (not protect_form or p_section in ('delete_free','delete_paid'));
 if not found and (p_section=any(unomesa_pin.sections(p_restaurant))) is distinct from p_enabled then return 'refresh'; end if;
 return 'ok';
end $$;

alter table unomesa_pin.signers drop constraint if exists signers_edit_rights_check;
alter table unomesa_pin.signers add constraint signers_edit_rights_check
 check (edit_rights <@ array['client','date','deposit','guests','time','area','all']::text[] and array_position(edit_rights,null) is null);

create or replace function unomesa_pin.rights(s unomesa_pin.signers) returns text[]
language sql immutable set search_path=pg_catalog as $$
 select case when 'all'=any(s.edit_rights) then array['all','client','date','time','guests','area','deposit']
   else coalesce(s.edit_rights,case when s.admin_pin then array['client','date','deposit'] else array['client'] end) end;
$$;

create or replace function public.v2_save_person_pin_permissions(p_restaurant uuid,p_signer uuid,p_name text,p_admin boolean,
 p_pin text,p_edit_rights text[],p_without_deposit boolean,p_with_deposit boolean)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare target uuid:=p_signer; result text; sections text[]; prior text[]:='{}'; old_paid boolean:=false; old_free boolean:=false; full_mode boolean; was_full boolean:=false; keep_full boolean;
begin
 if not unomesa_pin.allowed(p_restaurant,true) then raise insufficient_privilege; end if;
 if p_edit_rights is null or not (p_edit_rights <@ array['client','date','deposit','guests','time','area','all']) or array_position(p_edit_rights,null) is not null
   or p_without_deposit is null or p_with_deposit is null then return 'refresh'; end if;
 perform pg_advisory_xact_lock(hashtextextended('unomesa-reservation-pin:'||p_restaurant,0));
 sections:=unomesa_pin.sections(p_restaurant);
 select coalesce((select enabled and protect_form from unomesa_pin.policy where restaurant_id=p_restaurant),false) into full_mode;
 if target is not null then
   select unomesa_pin.section_rights(s),s.delete_with_deposit,s.delete_without_deposit,coalesce('all'=any(s.edit_rights),false) into prior,old_paid,old_free,was_full
     from unomesa_pin.signers s where s.restaurant_id=p_restaurant and s.id=target for update;
   if not found then return 'refresh'; end if;
 end if;
 if not ('delete_free'=any(sections)) then p_without_deposit:=old_free; end if;
 if not ('delete_paid'=any(sections)) then p_with_deposit:=old_paid; end if;
 keep_full:=case when full_mode then 'all'=any(p_edit_rights) else was_full end;
 if full_mode then
   p_edit_rights:=prior;
 elsif 'all'=any(p_edit_rights) then
   -- Compatibility with a previously open settings page.
   keep_full:=true;
   p_edit_rights:=prior;
 else
   -- A hidden grant cannot be added or lost when editing a different permission.
   select coalesce(array_agg(k order by k),'{}') into p_edit_rights from unnest(array['client','date','time','guests','deposit','area']) k
     where case when k=any(sections) then k=any(p_edit_rights) else k=any(prior) end;
 end if;
 if target is null then
   result:=unomesa_pin.configure(p_restaurant,'add',null,p_name,p_admin,p_pin);
   if result<>'ok' then return result; end if;
   select id into strict target from unomesa_pin.signers where restaurant_id=p_restaurant
     and name=regexp_replace(p_name,'^[[:space:]]+|[[:space:]]+$','','g');
 end if;
 update unomesa_pin.signers set edit_rights=case when keep_full then array['all'] else p_edit_rights end,
   field_grants=case when keep_full then p_edit_rights else null end,delete_without_deposit=p_without_deposit,delete_with_deposit=p_with_deposit
   where restaurant_id=p_restaurant and id=target;
 if not found then return 'refresh'; end if;
 return 'ok';
end $$;

create or replace function unomesa_pin.edit_options(r uuid) returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object('enabled',exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled),
 'protected_sections',unomesa_pin.sections(r),
 'protect_form',exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled and protect_form),
 'signers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'admin',s.admin_pin,'digits',s.pin_digits,
   'can_open_form',coalesce('all'=any(s.edit_rights),false),
   'edit_rights',case when exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled and protect_form)
     then case when 'all'=any(s.edit_rights) then array['all']::text[] else '{}'::text[] end
     else unomesa_pin.section_rights(s) end,'delete_without_deposit',s.admin_pin or s.delete_without_deposit,
   'delete_with_deposit',s.admin_pin or s.delete_with_deposit) order by s.name,s.id)
 from unomesa_pin.signers s where s.restaurant_id=r),'[]'::jsonb));
$$;

create or replace function unomesa_pin.fields(row_data jsonb) returns jsonb language sql immutable set search_path=pg_catalog as $$
 select jsonb_build_object('client_name',btrim(coalesce(row_data->>'client_name','')),'client_id',row_data->'client_id',
   'area',btrim(coalesce(row_data->>'area','')),'area_id',row_data->'area_id',
   'area_ids',coalesce(nullif(row_data->'area_ids','null'::jsonb),'[]'::jsonb),
   'event_date',row_data->'event_date','guests',coalesce((row_data->>'guests')::integer,0),
   'event_time',split_part(nullif(row_data->>'event_time','')::time::text,'.',1),'deposit',coalesce((row_data->>'deposit')::numeric,0),
   'payment_method',case when coalesce((row_data->>'deposit')::numeric,0)=0 then '' else btrim(coalesce(row_data->>'payment_method','')) end);
$$;
create or replace function unomesa_pin.required(fields jsonb) returns text[] language sql immutable set search_path=pg_catalog as $$
 select array_remove(array[case when fields ?| array['client_name','client_id'] then 'client' end,
   case when fields ?| array['area','area_id','area_ids'] then 'area' end,case when fields ? 'event_date' then 'date' end,case when fields ? 'guests' then 'guests' end,
   case when fields ? 'event_time' then 'time' end,case when fields ?| array['deposit','payment_method'] then 'deposit' end],null);
$$;


-- Only changed, enabled fields enter the challenge, the receipt and the audit attribution.
create or replace function unomesa_pin.protected_delta(a jsonb,b jsonb,sections text[]) returns jsonb
language sql immutable set search_path=pg_catalog as $$
 select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(unomesa_pin.delta(a,b))
 where unomesa_pin.required(jsonb_build_object(key,value)) && sections
 and not (key='area_ids' and a->>'area_id' is not null and a->'area_id'=b->'area_id' and
    a->'area_ids' in ('[]'::jsonb,jsonb_build_array(a->'area_id')) and b->'area_ids' in ('[]'::jsonb,jsonb_build_array(a->'area_id')));
$$;
-- JSON containment alone treats arrays as sets. Area selections must match exactly.
create or replace function unomesa_pin.matches(expected jsonb,actual jsonb) returns boolean
language sql immutable strict set search_path=pg_catalog as $$
 select not exists(select 1 from jsonb_each(actual) where expected->key is distinct from value);
$$;
create or replace function public.v2_authorize_event_edit(p_restaurant uuid,p_entity text,p_id uuid,p_before jsonb,p_after jsonb,
 p_signer uuid,p_pin text,p_client jsonb default null) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare sections text[]; prior jsonb; peer jsonb; curr jsonb; target jsonb; changed jsonb; verified jsonb; rights text[]; client uuid;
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
 sections:=unomesa_pin.sections(p_restaurant);
 curr:=unomesa_pin.fields(prior);
 if not unomesa_pin.matches(curr,p_before) or exists(select 1 from jsonb_object_keys(p_after) k where not (p_before ? k)) then return '{"code":"refresh"}'; end if;
 target:=unomesa_pin.fields(curr||p_after); changed:=unomesa_pin.protected_delta(curr,target,sections);
 if not ('client'=any(sections)) then p_client:=null; end if;
 if changed='{}'::jsonb and p_client is null then return '{"code":"ok"}'; end if;
 select unomesa_pin.section_rights(s) into rights from unomesa_pin.signers s where s.id=p_signer and s.restaurant_id=p_restaurant for update;
 if rights is null or not (unomesa_pin.required(changed) <@ rights) or (p_client is not null and not ('client'=any(rights))) then
   return '{"code":"edit_not_allowed"}'; end if;
 verified:=unomesa_pin.verify_signer(p_restaurant,p_signer,p_pin,false);
 if verified->>'code'<>'ok' then return verified; end if;
 if p_client is not null then
   client:=public.v2_find_or_create_client(p_restaurant_id=>p_restaurant,p_name=>target->>'client_name',
     p_phone=>coalesce(p_client->>'phone',''),p_email=>coalesce(p_client->>'email',''));
   target:=jsonb_set(target,'{client_id}',to_jsonb(client)); changed:=unomesa_pin.protected_delta(curr,target,sections);
 end if;
 delete from unomesa_pin.rename_receipts where expires_at<=clock_timestamp() and used_xid is null;
 if changed<>'{}'::jsonb then
   insert into unomesa_pin.rename_receipts(restaurant_id,actor,session_id,entity,record_id,old_name_hash,new_name_hash,linked_id,
     linked_old_hash,signer_id,signer_name,expires_at,old_fields,new_fields,linked_fields)
   values(p_restaurant,auth.uid(),session_key,p_entity,p_id,unomesa_pin.name_hash(curr->>'client_name'),unomesa_pin.name_hash(target->>'client_name'),
     (peer->>'id')::uuid,unomesa_pin.name_hash(peer->>'client_name'),p_signer,verified->>'name',clock_timestamp()+interval '2 minutes',
     unomesa_pin.protected_delta(target,curr,sections),changed,unomesa_pin.fields(peer))
   on conflict(restaurant_id,actor,session_id,entity,record_id) do update set form_token=null,old_name_hash=excluded.old_name_hash,new_name_hash=excluded.new_name_hash,
     linked_id=excluded.linked_id,linked_old_hash=excluded.linked_old_hash,signer_id=excluded.signer_id,signer_name=excluded.signer_name,
     expires_at=excluded.expires_at,used_xid=null,old_fields=excluded.old_fields,new_fields=excluded.new_fields,linked_fields=excluded.linked_fields;
 end if;
 return jsonb_build_object('code','ok','client_id',client);
end $$;


create or replace function unomesa_pin.guard_event_edit() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare old_values jsonb:=unomesa_pin.fields(to_jsonb(old)); new_values jsonb:=unomesa_pin.fields(to_jsonb(new));
 sections text[]; changed jsonb; prior jsonb;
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
 sections:=unomesa_pin.sections(old.restaurant_id);
 changed:=unomesa_pin.protected_delta(old_values,new_values,sections);
 if changed='{}'::jsonb then return new; end if;
 prior:=unomesa_pin.protected_delta(new_values,old_values,sections);
 update unomesa_pin.rename_receipts set used_xid=txid_current() where restaurant_id=old.restaurant_id and actor=auth.uid()
   and session_id=session_key and entity=tg_table_name and record_id=old.id and used_xid is null and expires_at>clock_timestamp()
   and form_token is null and ((old_fields=prior and new_fields=changed)
      or (tg_table_name='v2_quotes' and new_fields ?| array['area','area_id','area_ids']
          and new_fields-array['area','area_id','area_ids']=changed-array['area','area_id','area_ids']
          and unomesa_pin.matches(new_fields,changed) and unomesa_pin.matches(old_fields,prior)));
 -- SQL 61 writes a quote's list of area IDs after the main quote update.
 if found then return new; end if;
 if tg_table_name='v2_quotes' and changed-array['area','area_id','area_ids']='{}'::jsonb
   and exists(select 1 from unomesa_pin.rename_receipts t where t.restaurant_id=old.restaurant_id and t.actor=auth.uid()
    and t.session_id=session_key and t.entity=tg_table_name and t.record_id=old.id and t.used_xid=txid_current()
    and t.form_token is null and unomesa_pin.matches(t.old_fields,prior) and unomesa_pin.matches(t.new_fields,changed)) then return new; end if;
 if exists(select 1 from unomesa_pin.rename_receipts t where t.restaurant_id=old.restaurant_id and t.actor=auth.uid() and t.session_id=session_key
    and t.used_xid=txid_current() and t.entity<>tg_table_name and t.linked_id=old.id and unomesa_pin.matches(t.new_fields,changed) and unomesa_pin.matches(t.linked_fields,prior)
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

create or replace function unomesa_pin.stamp_rename() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare edits jsonb:=unomesa_pin.protected_delta(unomesa_pin.fields(new.old_data::jsonb),unomesa_pin.fields(new.new_data::jsonb),unomesa_pin.sections(new.restaurant_id));
begin
 select signer_id,signer_name into new.rename_authorizer_id,new.rename_authorizer_name from unomesa_pin.rename_receipts
 where restaurant_id=new.restaurant_id and actor=new.changed_by and used_xid=txid_current() and form_token is not null
   and ((entity=new.table_name and record_id=new.record_id) or (entity<>new.table_name and linked_id=new.record_id)) limit 1;
 if found then return new; end if;
 if edits='{}'::jsonb then return new; end if;
 select signer_id,signer_name into new.rename_authorizer_id,new.rename_authorizer_name from unomesa_pin.rename_receipts
 where restaurant_id=new.restaurant_id and actor=new.changed_by and used_xid=txid_current() and unomesa_pin.matches(new_fields,edits)
   and ((entity=new.table_name and record_id=new.record_id) or (entity<>new.table_name and linked_id=new.record_id)) limit 1;
 return new;
end $$;

-- Single-reservation switches never waive the administrative PIN for bulk or permanent deletion.
create or replace function public.v2_delete_reservations_with_reason(
  p_restaurant uuid, p_ids uuid[], p_name text, p_reason text, p_permanent boolean default false
) returns void language plpgsql security invoker set search_path = pg_catalog,public as $$
declare
  target uuid;
  signature text := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$','','g');
  reason text := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$','','g');
  previous_context text := coalesce(current_setting('unomesa.reservation_deletion',true),'');
  previous_recycle text := coalesce(current_setting('mrmaa.recycle_operation',true),'');
begin
  if auth.uid() is null or not coalesce(public.v2_mfa_session_allowed(),false)
     or not coalesce(public.v2_has_role(p_restaurant,
       case when p_permanent then array['administrador','admin'] else array['administrador','admin','gerente'] end),false) then
    raise exception 'Su acceso no permite realizar esta acción. Consulte al administrador.' using errcode='42501';
  end if;
  if coalesce(length(signature),0) not between 1 and 120 or coalesce(length(reason),0) not between 1 and 500 then
    raise exception 'Indique su nombre y el motivo de la eliminación.' using errcode='22023';
  end if;
  if coalesce(cardinality(p_ids),0)=0 or p_permanent is null or array_position(p_ids,null::uuid) is not null then
    raise exception 'Seleccione las reservaciones.' using errcode='22023';
  end if;
  for target in select distinct id from unnest(p_ids) as ids(id) order by id loop
    perform 1 from public.v2_reservations r where r.restaurant_id=p_restaurant and r.id=target
      and (r.deleted_at is not null)=p_permanent for update;
    if not found then
      raise exception 'La selección cambió. Actualice la lista y revise las reservaciones.';
    end if;
    perform set_config('unomesa.reservation_deletion', jsonb_build_object(
      'restaurant',p_restaurant,'record',target,'count',cardinality(p_ids),'name',signature,'reason',reason,
      'action',case when p_permanent then 'eliminado_definitivamente' else 'enviado_papelera' end)::text,true);
    if p_permanent then
      perform public.v2_purge_record('reservaciones',target);
    else
      perform public.v2_soft_delete('reservaciones',target);
    end if;
  end loop;
  perform set_config('unomesa.reservation_deletion',previous_context,true);
  perform set_config('mrmaa.recycle_operation',previous_recycle,true);
end;
$$;
create or replace function unomesa_pin.deletion_options(r uuid, has_deposit boolean, admin_only boolean)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare active boolean;
begin
  if not unomesa_pin.allowed(r,false) then raise insufficient_privilege; end if;
  select exists(select 1 from unomesa_pin.policy where restaurant_id=r and enabled) into active;
  if has_deposit is not null and not admin_only then
    active:=active and (case when has_deposit then 'delete_paid' else 'delete_free' end)=any(unomesa_pin.sections(r));
  end if;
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
create or replace function unomesa_pin.guard_audit()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare proof jsonb; permanent boolean:=new.action='eliminado_definitivamente'; paid numeric;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('unomesa-reservation-pin:'||new.restaurant_id,0));
  new.deletion_authorizer_id:=null;
  if not exists(select 1 from unomesa_pin.policy where restaurant_id=new.restaurant_id and enabled) then return new; end if;
  if not permanent and not coalesce(new.old_data::jsonb ? 'deposit',false) then
    select r.deposit into strict paid from public.v2_reservations r where r.restaurant_id=new.restaurant_id and r.id=new.record_id;
  else
    paid:=(new.old_data->>'deposit')::numeric;
  end if;
  if not permanent and (nullif(current_setting('unomesa.reservation_deletion',true),'')::jsonb->>'count')::int=1
    and not ((case when coalesce(paid,0)>0 then 'delete_paid' else 'delete_free' end)=any(unomesa_pin.sections(new.restaurant_id)))
    then return new; end if;
  proof:=nullif(current_setting('unomesa.pin_approval',true),'')::jsonb;
  if proof->>'r' is distinct from new.restaurant_id::text or proof->>'u' is distinct from auth.uid()::text
     or (proof->'ids' ? new.record_id::text) is not true or (proof->>'permanent')::boolean is distinct from permanent
     or proof->>'name' is distinct from new.deletion_name then raise exception 'Se requiere autorización por PIN.'; end if;
  if not exists(select 1 from unomesa_pin.signers s where s.restaurant_id=new.restaurant_id
    and s.id=(proof->>'signer')::uuid and s.name=new.deletion_name
    and unomesa_pin.may_delete(s,coalesce(paid,0)>0,permanent or jsonb_array_length(proof->'ids')>1)) then
    raise exception 'El PIN seleccionado no autoriza esta eliminación.';
  end if;
  new.deletion_authorizer_id:=(proof->>'signer')::uuid;
  return new;
end;
$$;

revoke all on function unomesa_pin.section_rights(unomesa_pin.signers),unomesa_pin.sections(uuid),unomesa_pin.protected_delta(jsonb,jsonb,text[]),
 unomesa_pin.matches(jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.v2_set_pin_section(uuid,text,boolean,uuid) from public,anon;
grant execute on function public.v2_set_pin_section(uuid,text,boolean,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
