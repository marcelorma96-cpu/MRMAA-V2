-- UnoMesa 119. Configurar áreas y mesas desde el plano o desde Configuración.
-- Requiere el catálogo compartido y las verificaciones actuales de v2_floor_save_layout.
-- No modifica registros existentes ni los permisos de lectura y asignación de mesas.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Mantener la política de sesión/MFA, la lectura y la eliminación física sin cambios.
alter policy reservation_areas_insert on public.v2_reservation_areas
  with check (restaurant_id in (select public.v2_accessible_restaurants(array['administrador','admin','gerente']::text[])));
alter policy reservation_areas_update on public.v2_reservation_areas
  using (restaurant_id in (select public.v2_accessible_restaurants(array['administrador','admin','gerente']::text[])))
  with check (restaurant_id in (select public.v2_accessible_restaurants(array['administrador','admin','gerente']::text[])));

-- Ejecutar con el rol del usuario para conservar RLS y los triggers del catálogo.
-- La escritura del plano usa la función existente que valida el acceso, el plan,
-- las ocupaciones históricas, los límites y la revisión de la distribución.
create or replace function public.v2_floor_save_setup(
  p_restaurant_id uuid, p_revision integer, p_layout jsonb, p_changes jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_layout jsonb := p_layout;
  v_saved jsonb := '[]'::jsonb;
  v_change jsonb;
  v_room jsonb;
  v_index integer;
  v_id uuid;
  v_name text;
  v_requested text;
  v_active boolean;
  v_revision integer;
begin
  if not exists (
    select 1 from public.v2_accessible_restaurants(array['administrador','admin','gerente']::text[]) as allowed(id)
    where allowed.id = p_restaurant_id
  ) then raise exception 'FLOOR_ACCESS'; end if;
  if jsonb_typeof(p_changes) is distinct from 'array'
      or jsonb_typeof(v_layout->'areas') is distinct from 'array'
      or octet_length(v_layout::text) > 200000 or octet_length(p_changes::text) > 32000
      or p_revision is null then raise exception 'FLOOR_LAYOUT'; end if;
  if jsonb_array_length(p_changes) not between 1 and 20 or jsonb_array_length(v_layout->'areas') > 20
      or (select count(distinct value->>'roomId') from jsonb_array_elements(p_changes)) <> jsonb_array_length(p_changes)
    then raise exception 'FLOOR_LAYOUT'; end if;

  for v_change in select value from jsonb_array_elements(p_changes) order by value->>'roomId' loop
    v_requested := trim(v_change->>'name');
    select e.room,(e.n-1)::integer into v_room,v_index
      from jsonb_array_elements(v_layout->'areas') with ordinality as e(room,n)
      where e.room->>'id' = v_change->>'roomId';
    if not found or jsonb_typeof(v_change->'name') is distinct from 'string'
       or length(v_requested) not between 1 and 60
       or v_room->>'name' is distinct from v_requested
       or v_room->>'eventAreaId' is distinct from v_change->>'eventAreaId'
      then raise exception 'FLOOR_LAYOUT'; end if;

    if v_change->>'eventAreaId' is not null then
      -- Una segunda ventana pudo renombrar o archivar el área después de abrir el editor.
      update public.v2_reservation_areas as a set name=v_requested
        where a.restaurant_id=p_restaurant_id and a.id=(v_change->>'eventAreaId')::uuid
          and a.active and a.name=v_change->>'oldName'
        returning a.id,a.name into v_id,v_name;
      if not found then raise exception 'FLOOR_CATALOG_CHANGED'; end if;
    else
      -- Una coincidencia archivada conserva su id, sus vínculos y su historial.
      select a.id,a.name,a.active into v_id,v_name,v_active
        from public.v2_reservation_areas as a
        where a.restaurant_id=p_restaurant_id and public.v2_area_key(a.name)=public.v2_area_key(v_requested)
        for update;
      if not found then
        insert into public.v2_reservation_areas(restaurant_id,name) values(p_restaurant_id,v_requested)
          returning id,name into v_id,v_name;
      elsif not v_active then
        update public.v2_reservation_areas as a set active=true,name=v_requested
          where a.restaurant_id=p_restaurant_id and a.id=v_id and not a.active
          returning a.id,a.name into v_id,v_name;
        if not found then raise exception 'FLOOR_CATALOG_CHANGED'; end if;
      elsif v_name is distinct from v_requested then
        raise exception 'FLOOR_CATALOG_CHANGED';
      end if;
    end if;
    if exists (select 1 from jsonb_array_elements(v_layout->'areas') as e(room)
      where e.room->>'id' <> v_change->>'roomId' and e.room->>'eventAreaId'=v_id::text)
      then raise exception 'FLOOR_CATALOG_CHANGED'; end if;
    v_layout := jsonb_set(v_layout,array['areas',v_index::text,'eventAreaId'],to_jsonb(v_id));
    v_layout := jsonb_set(v_layout,array['areas',v_index::text,'name'],to_jsonb(v_name));
    v_saved := v_saved || jsonb_build_array(jsonb_build_object('id',v_id,'name',v_name));
  end loop;

  -- Si la revisión está desactualizada o falla cualquier validación se revierte todo.
  v_revision := public.v2_floor_save_layout(p_restaurant_id,p_revision,v_layout);
  return jsonb_build_object('layout',v_layout,'revision',v_revision,'areas',v_saved);
end $$;
revoke all on function public.v2_floor_save_setup(uuid,integer,jsonb,jsonb) from public,anon;
grant execute on function public.v2_floor_save_setup(uuid,integer,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
