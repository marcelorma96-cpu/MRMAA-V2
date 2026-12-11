-- SOLO LECTURA. No es una migración. Ejecutar completo antes del SQL 73.
-- Devuelve únicamente cantidades: nunca nombres, clientes, importes ni IDs.
-- Puede leer muchas filas; si excede 15 s se cancela sin cambiar información.
-- Si falta una tabla, se detiene: confirmar los módulos instalados.
-- Si algún total es mayor que cero, revisar su causa antes de instalar SQL 73.
-- No borrar ni reparar registros automáticamente.
begin read only;
set local statement_timeout='15s';
set local lock_timeout='1s';
select 'asignaciones_reserva' as relacion,count(*) as referencias_inconsistentes
from public.v2_floor_seatings c left join public.v2_reservations p on p.id=c.reservation_id
where p.restaurant_id is distinct from c.restaurant_id
union all
select 'propuestas_cotizacion',count(*) from public.v2_floor_quote_plans c left join public.v2_quotes p on p.id=c.quote_id
where p.restaurant_id is distinct from c.restaurant_id
union all
select 'tareas_cotizacion',count(*) from public.v2_event_tasks c left join public.v2_quotes p on p.id=c.quote_id
where c.quote_id is not null and p.restaurant_id is distinct from c.restaurant_id
union all
select 'tareas_reserva',count(*) from public.v2_event_tasks c left join public.v2_reservations p on p.id=c.reservation_id
where c.reservation_id is not null and p.restaurant_id is distinct from c.restaurant_id
union all
select 'solicitudes_cotizacion',count(*) from public.v2_public_requests c left join public.v2_quotes p on p.id=c.quote_id
where c.quote_id is not null and p.restaurant_id is distinct from c.restaurant_id;
rollback;
