-- UnoMesa · Defensa adicional de referencias entre negocios · 28 noviembre 2026.
-- NUEVA migración: requiere los módulos Plano/Seguimiento/Buzón ya instalados
-- y la protección de identidad original de cotizaciones/reservas.
-- No requiere volver a ejecutar SQL históricos ni modificar las migraciones anteriores.
-- Antes, revisar scripts/preflight_referencias_2026-11-28.sql (solo lectura).
-- No actualiza, borra ni recorre registros existentes. No cambia RLS ni permisos de tablas.
-- Protege INSERT/UPDATE futuros, incluso desde escrituras privilegiadas. Los cruces
-- históricos, si existieran, se revisan por separado: no se corrigen automáticamente.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$
begin
 if to_regclass('public.v2_floor_seatings') is null
 or to_regclass('public.v2_floor_quote_plans') is null
 or to_regclass('public.v2_event_tasks') is null
 or to_regclass('public.v2_public_requests') is null
 or to_regclass('public.v2_reservations') is null
 or to_regclass('public.v2_quotes') is null then
  raise exception 'Faltan módulos requeridos. No se instaló la defensa de referencias.';
 end if;
 if to_regprocedure('public.v2_guard_tenant_reference()') is null
 or not exists(select 1 from pg_trigger t where t.tgrelid='public.v2_quotes'::regclass and t.tgfoid=to_regprocedure('public.v2_guard_tenant_reference()') and t.tgenabled in ('O','A') and not t.tgisinternal)
 or not exists(select 1 from pg_trigger t where t.tgrelid='public.v2_reservations'::regclass and t.tgfoid=to_regprocedure('public.v2_guard_tenant_reference()') and t.tgenabled in ('O','A') and not t.tgisinternal) then
  raise exception 'Falta la protección de identidad de cotizaciones/reservas. Revisar el diagnóstico antes de instalar.';
 end if;
end $$;

-- Primer argumento: identidad de la fila. Luego pares columna / tabla padre.
-- Los argumentos son fijos en los triggers de abajo; nunca provienen del cliente.
create or replace function public.v2_guard_private_tenant_reference()
returns trigger language plpgsql security definer set search_path='' as $$
declare data jsonb:=to_jsonb(new); prior jsonb; rid uuid; parent uuid; value uuid; i integer;
begin
 rid:=nullif(data->>'restaurant_id','')::uuid;
 if rid is null then raise exception 'Falta el restaurante del registro.' using errcode='23514'; end if;
 if tg_op='UPDATE' then
  prior:=to_jsonb(old);
  if data->>'restaurant_id' is distinct from prior->>'restaurant_id'
   or data->>tg_argv[0] is distinct from prior->>tg_argv[0] then
   raise exception 'No se puede cambiar la identidad del registro.' using errcode='23514';
  end if;
 end if;
 i:=1;
 while i<tg_nargs loop
  value:=nullif(data->>tg_argv[i],'')::uuid;
  if value is not null then
   execute format('select restaurant_id from public.%I where id=$1 for key share',tg_argv[i+1]) into parent using value;
   if parent is distinct from rid then
    raise exception 'El registro relacionado no pertenece a este restaurante.' using errcode='23514';
   end if;
  end if;
  i:=i+2;
 end loop;
 return new;
end $$;
revoke all on function public.v2_guard_private_tenant_reference() from public,anon,authenticated;

drop trigger if exists v2_private_tenant_reference on public.v2_floor_seatings;
create trigger v2_private_tenant_reference before insert or update on public.v2_floor_seatings
for each row execute function public.v2_guard_private_tenant_reference('reservation_id','reservation_id','v2_reservations');
drop trigger if exists v2_private_tenant_reference on public.v2_floor_quote_plans;
create trigger v2_private_tenant_reference before insert or update on public.v2_floor_quote_plans
for each row execute function public.v2_guard_private_tenant_reference('quote_id','quote_id','v2_quotes');
drop trigger if exists v2_private_tenant_reference on public.v2_event_tasks;
create trigger v2_private_tenant_reference before insert or update on public.v2_event_tasks
for each row execute function public.v2_guard_private_tenant_reference('id','quote_id','v2_quotes','reservation_id','v2_reservations');
drop trigger if exists v2_private_tenant_reference on public.v2_public_requests;
create trigger v2_private_tenant_reference before insert or update on public.v2_public_requests
for each row execute function public.v2_guard_private_tenant_reference('id','quote_id','v2_quotes');
commit;
