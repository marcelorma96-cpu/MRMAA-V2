-- SOLO LECTURA. No es una migración. Ejecutar completo antes del SQL75.
-- Cantidad de eventos con algún UUID de área inexistente o de otro negocio.
-- No exporta nombres, importes, UUID ni filas. No cambia ni repara información.
-- Referencias históricas sin modificar se conservan al instalar SQL75.
-- Puede leer muchas filas; si excede 15s se cancela. Cancelación no significa cero.
begin read only;
set local statement_timeout='15s';
set local lock_timeout='1s';
select 'cotizaciones' as entidad,count(*) as eventos_con_referencias_inconsistentes
from public.v2_quotes q
where exists(select 1 from unnest(coalesce(q.area_ids,'{}'::uuid[])||array[q.area_id]) a
 where a is not null and not exists(select 1 from public.v2_reservation_areas r where r.id=a and r.restaurant_id=q.restaurant_id))
union all
select 'reservas',count(*) from public.v2_reservations q
where exists(select 1 from unnest(coalesce(q.area_ids,'{}'::uuid[])||array[q.area_id]) a
 where a is not null and not exists(select 1 from public.v2_reservation_areas r where r.id=a and r.restaurant_id=q.restaurant_id));
rollback;
