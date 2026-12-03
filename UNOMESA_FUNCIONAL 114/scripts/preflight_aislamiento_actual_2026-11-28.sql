-- UNOMESA / COMPROBACIÓN PREVIA DE AISLAMIENTO / 28 NOV 2026
-- SOLO LECTURA: NO es una migración. Ejecutar el archivo completo.
-- Devuelve un JSON con contadores, metadatos técnicos y límites de planes.
-- No exporta nombres, correos, importes, UUID ni filas de clientes/eventos.
-- La configuración global de planes NO es un listado de negocios o usuarios.
-- Incluye código de triggers de la tabla legada public.reservas: revisar sus
-- literales antes de compartir; es código interno, no datos de reservas.
-- No ejecuta funciones de negocio ni aplica SQL73/74/75. No repara ni borra.
-- READ ONLY protege la transacción; termina en ROLLBACK.
-- Si algún contador es mayor que cero, revisar su causa. Un padre inexistente
-- puede corresponder a historia antigua; no equivale a lectura de otro negocio.
-- Un timeout/error NO significa cero inconsistencias. Tiempo máximo: 15s.
-- Ejecutar en SQL Editor con la cuenta administradora y exportar la celda
-- comprobacion como JSON o el resultado como CSV, no solo el mensaje Success.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='1s';
WITH referencias AS (
select 'asignaciones_reserva'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_floor_seatings c left join public.v2_reservations p on p.id=c.reservation_id
where c.reservation_id is not null
union all
select 'propuestas_cotizacion'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_floor_quote_plans c left join public.v2_quotes p on p.id=c.quote_id
where c.quote_id is not null
union all
select 'tareas_cotizacion'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_event_tasks c left join public.v2_quotes p on p.id=c.quote_id
where c.quote_id is not null
union all
select 'tareas_reserva'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_event_tasks c left join public.v2_reservations p on p.id=c.reservation_id
where c.reservation_id is not null
union all
select 'solicitudes_cotizacion'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_public_requests c left join public.v2_quotes p on p.id=c.quote_id
where c.quote_id is not null
union all
select 'cotizaciones_cliente'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_quotes c left join public.v2_clients p on p.id=c.client_id
where c.client_id is not null
union all
select 'reservas_cliente'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_reservations c left join public.v2_clients p on p.id=c.client_id
where c.client_id is not null
union all
select 'reservas_cotizacion'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_reservations c left join public.v2_quotes p on p.id=c.quote_id
where c.quote_id is not null
union all
select 'empleados_area'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_employees c left join public.v2_areas p on p.id=c.area_id
where c.area_id is not null
union all
select 'horarios_area'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_schedules c left join public.v2_areas p on p.id=c.area_id
where c.area_id is not null
union all
select 'horarios_empleado'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_schedules c left join public.v2_employees p on p.id=c.employee_id
where c.employee_id is not null
union all
select 'horarios_turno'::text as relacion,
 count(*) filter(where p.restaurant_id is distinct from c.restaurant_id) as referencias_inconsistentes,
 count(*) filter(where p.id is null) as padre_inexistente,
 count(*) filter(where p.id is not null and p.restaurant_id is distinct from c.restaurant_id) as otro_negocio
from public.v2_schedules c left join public.v2_shifts p on p.id=c.shift_id
where c.shift_id is not null
), eventos AS (
 select 'cotizaciones_areas'::text as relacion,q.restaurant_id,q.area_id,q.area_ids from public.v2_quotes q
 union all
 select 'reservas_areas',q.restaurant_id,q.area_id,q.area_ids from public.v2_reservations q
), area_labels(relacion) AS (values('cotizaciones_areas'::text),('reservas_areas'::text)), areas_eventos AS (
 select l.relacion,
 count(*) filter(where f.inexistente or f.ajena) as referencias_inconsistentes,
 count(*) filter(where f.inexistente) as padre_inexistente,
 count(*) filter(where f.ajena) as otro_negocio
 from area_labels l left join eventos e on e.relacion=l.relacion cross join lateral (
  select bool_or(p.id is null) as inexistente,
   bool_or(p.id is not null and p.restaurant_id is distinct from e.restaurant_id) as ajena
  from unnest(coalesce(e.area_ids,'{}'::uuid[])||array[e.area_id]) a
  left join public.v2_reservation_areas p on p.id=a where a is not null
 ) f group by l.relacion
), areas_turnos AS (
 select 'turnos_areas'::text as relacion,
 count(*) filter(where f.inexistente or f.ajena) as referencias_inconsistentes,
 count(*) filter(where f.inexistente) as padre_inexistente,
 count(*) filter(where f.ajena) as otro_negocio
 from public.v2_shifts s cross join lateral (
  select bool_or(p.id is null) as inexistente,
   bool_or(p.id is not null and p.restaurant_id is distinct from s.restaurant_id) as ajena
  from unnest(coalesce(s.schedule_area_ids,'{}'::uuid[])) a
  left join public.v2_areas p on p.id=a where a is not null
 ) f
), comprobaciones AS (
 select * from referencias union all select * from areas_eventos union all select * from areas_turnos
), legado AS (select c.* from pg_class c where c.oid=to_regclass('public.reservas'))
SELECT jsonb_build_object(
 'format_version',1,
 'generated_at',now(),
 'transaction_read_only',current_setting('transaction_read_only'),
 'checks',coalesce((select jsonb_agg(to_jsonb(c) order by relacion) from comprobaciones c),'[]'::jsonb),
 'plan_limits',coalesce((select jsonb_agg(jsonb_build_object(
  'plan_code',p.plan_code,'max_clients',p.max_clients,'max_quotes',p.max_quotes,'max_reservations',p.max_reservations
 ) order by p.plan_code) from public.v2_plan_limits p),'[]'::jsonb),
 'legacy_metadata',jsonb_build_object(
  'schema','public','table','reservas','present',exists(select 1 from legado),
  'relation',(select jsonb_build_object('kind',c.relkind,'owner',pg_get_userbyid(c.relowner),
   'acl',c.relacl::text,'rls_enabled',c.relrowsecurity,'rls_forced',c.relforcerowsecurity) from legado c),
  'columns',coalesce((select jsonb_agg(jsonb_build_object('name',a.attname,
   'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
   'default_expression',pg_get_expr(ad.adbin,ad.adrelid)) order by a.attnum)
   from legado c join pg_attribute a on a.attrelid=c.oid
   left join pg_attrdef ad on ad.adrelid=c.oid and ad.adnum=a.attnum
   where a.attnum>0 and not a.attisdropped),'[]'::jsonb),
  'constraints',coalesce((select jsonb_agg(jsonb_build_object('name',x.conname,'type',x.contype,
   'validated',x.convalidated,'definition',pg_get_constraintdef(x.oid)) order by x.conname)
   from legado c join pg_constraint x on x.conrelid=c.oid),'[]'::jsonb),
  'triggers',coalesce((select jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,
   'definition',pg_get_triggerdef(t.oid),'function_schema',n.nspname,'function_name',p.proname,
   'function_definition',pg_get_functiondef(p.oid)) order by t.tgname)
   from legado c join pg_trigger t on t.tgrelid=c.oid join pg_proc p on p.oid=t.tgfoid
   join pg_namespace n on n.oid=p.pronamespace where not t.tgisinternal),'[]'::jsonb),
  'policies',coalesce((select jsonb_agg(jsonb_build_object('name',policyname,'roles',roles,
   'command',cmd,'permissive',permissive,'using',qual,'with_check',with_check) order by policyname)
   from pg_policies where schemaname='public' and tablename='reservas'),'[]'::jsonb)
 ),
 'limitations',jsonb_build_array(
  'Solo lectura: no corrige referencias ni cambia configuración o registros.',
  'Los contadores de arrays cuentan eventos/turnos con algún problema; no cantidad de UUID. Una fila puede figurar en ambas categorías.',
  'Un contador cero cubre solo las relaciones enumeradas, no certifica todo el sistema ni las llamadas privilegiadas.',
  'No se han consultado filas de la tabla legada reservas. Se exporta solo su estructura y código de triggers.',
  'La fecha corresponde a una sola captura: la actividad posterior puede cambiar los resultados.',
  'Si falta una columna/tabla o vence el timeout, el error no significa ausencia de problemas.'
 )
) AS comprobacion;
ROLLBACK;
