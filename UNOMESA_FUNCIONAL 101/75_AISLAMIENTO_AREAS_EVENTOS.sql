-- UnoMesa · Pertenencia de áreas en cotizaciones/reservas · 28 noviembre 2026.
-- NUEVA migración. Requiere columnas de áreas múltiples y guards históricos de identidad.
-- No reinstalar SQL anteriores. No actualiza, borra ni recorre filas existentes.
-- Antes: diagnóstico actual y scripts/preflight_areas_eventos_2026-11-28.sql.
-- Valida INSERT y UPDATE solo si cambia area_id/area_ids. Los valores históricos
-- sin modificar se conservan, incluso si un área ya no existe. Permite limpiar áreas.
-- No redefine estado activo, borrado lógico, duplicados ni orden de selección.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$
declare t text; guard oid:=to_regprocedure('public.v2_guard_tenant_reference()');
begin
 foreach t in array array['v2_quotes','v2_reservations','v2_reservation_areas'] loop
  if to_regclass('public.'||t) is null then
   raise exception 'Falta el módulo de áreas de eventos. No se instaló la protección.';
  end if;
  if guard is null or not exists(select 1 from pg_trigger x where x.tgrelid=to_regclass('public.'||t) and x.tgfoid=guard and x.tgenabled in ('O','A') and not x.tgisinternal) then
   raise exception 'Falta la protección de identidad del módulo. Revisar el diagnóstico antes de instalar.';
  end if;
  if not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.'||t) and a.attname='id' and a.atttypid='uuid'::regtype and a.attnum>0 and not a.attisdropped)
   or not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.'||t) and a.attname='restaurant_id' and a.atttypid='uuid'::regtype and a.attnum>0 and not a.attisdropped) then
   raise exception 'El esquema de identidad no coincide. No se instaló la protección.';
  end if;
  if t<>'v2_reservation_areas' and (
   not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.'||t) and a.attname='area_id' and a.atttypid='uuid'::regtype and a.attnum>0 and not a.attisdropped)
   or not exists(select 1 from pg_attribute a where a.attrelid=to_regclass('public.'||t) and a.attname='area_ids' and a.atttypid='uuid[]'::regtype and a.attnum>0 and not a.attisdropped)) then
   raise exception 'Faltan columnas UUID/UUID[] de áreas. No se instaló la protección.';
  end if;
 end loop;
end $$;

create or replace function public.v2_guard_event_area_tenant()
returns trigger language plpgsql security definer set search_path='' as $$
declare area uuid; parent uuid;
begin
 if tg_op='UPDATE' then
  if new.area_id is not distinct from old.area_id and new.area_ids is not distinct from old.area_ids then
   return new;
  end if;
 end if;
 if new.restaurant_id is null then raise exception 'Falta el restaurante del evento.' using errcode='23514';end if;
 -- Se comprueba cada UUID no nulo una vez. No se modifica el array original.
 for area in select distinct a from unnest(coalesce(new.area_ids,'{}'::uuid[])||array[new.area_id]) a where a is not null order by a loop
  select r.restaurant_id into parent from public.v2_reservation_areas r where r.id=area for key share;
  if parent is distinct from new.restaurant_id then
   raise exception 'El área no pertenece a este restaurante o ya no existe.' using errcode='23514';
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.v2_guard_event_area_tenant() from public,anon,authenticated;

drop trigger if exists v2_event_area_tenant on public.v2_quotes;
create trigger v2_event_area_tenant before insert or update on public.v2_quotes
for each row execute function public.v2_guard_event_area_tenant();
drop trigger if exists v2_event_area_tenant on public.v2_reservations;
create trigger v2_event_area_tenant before insert or update on public.v2_reservations
for each row execute function public.v2_guard_event_area_tenant();
commit;
