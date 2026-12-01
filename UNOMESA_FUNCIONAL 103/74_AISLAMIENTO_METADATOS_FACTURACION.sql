-- UnoMesa: limitar metadatos de facturación al negocio autorizado.
-- REVISIÓN 28 NOV 2026 tras contrastar el diagnóstico real (alta inicial incluida).
-- Requiere SQL 56 y 57 y los controles de sesión/MFA ya instalados.
-- Instalación repetible. Solo funciones/permisos: no modifica ni elimina datos.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$
declare signature text;
begin
 foreach signature in array array[
  'auth.role()', 'public.v2_session_alive()', 'public.v2_mfa_session_allowed()',
  'public.v2_effective_membership(uuid)', 'public.v2_billing_root(uuid)',
  'public.v2_branch_enabled(uuid)', 'public.v2_billing_exempt_single(uuid)',
  'public.v2_billing_can_write_single(uuid)', 'public.v2_trial_access_allowed_single(uuid)',
  'public.v2_plan_user_limit(uuid)', 'public.v2_plan_has_schedules(uuid)'
 ] loop
  if to_regprocedure(signature) is null then
   raise exception 'Falta dependencia de facturación: %. No se aplicó SQL 74.',signature;
  end if;
 end loop;
 if to_regclass('public.v2_support_grants') is null or to_regclass('public.v2_branches') is null then
  raise exception 'Faltan tablas de soporte/sucursales. No se aplicó SQL 74.';
 end if;
end $$;

create or replace function public.v2_billing_metadata_access(p_restaurant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare membership jsonb; candidate uuid;
 allowed_roles constant text[]:=array['administrador','admin','gerente','operacion','lectura','soporte_editor','soporte_lectura'];
begin
 -- JWT verificado por PostgREST. current_user sería el dueño de esta función.
 if coalesce(auth.role(),'')='service_role' then return true; end if;
 if auth.uid() is null or not coalesce(public.v2_session_alive(),false)
  or not coalesce(public.v2_mfa_session_allowed(),false) then return false; end if;
 membership:=to_jsonb(public.v2_effective_membership(p_restaurant));
 if membership->>'status'='activo' and lower(btrim(membership->>'role'))=any(allowed_roles) then return true; end if;

 -- El alta por correo crea la raíz antes del primer INSERT de membresía.
 -- Sus triggers deben poder evaluar el plan/trial real del propietario verificado.
 -- Solo acepta una raíz propia SIN ninguna membresía; no reactiva miembros
 -- inactivos ni permite otros negocios. Sesión/MFA ya se comprobaron arriba.
 if exists(select 1 from public.v2_restaurants r
  where r.id=p_restaurant and r.billing_parent_id is null and r.owner_id=auth.uid()
   and not exists(select 1 from public.v2_members m where m.restaurant_id=r.id)) then
  return true;
 end if;

 -- La facturación de una sucursal usa los booleanos de su propia raíz.
 -- Esto no habilita otra sucursal: este camino acepta solamente una raíz.
 if not exists(select 1 from public.v2_restaurants r where r.id=p_restaurant and r.billing_parent_id is null) then return false; end if;
 for candidate in
  select r.id from public.v2_restaurants r
  join public.v2_branches b on b.restaurant_id=r.id and b.root_id=p_restaurant
  where r.billing_parent_id=p_restaurant and b.status in ('active','archived') and b.deleted_at is null
   and (exists(select 1 from public.v2_members m where m.restaurant_id=r.id and m.user_id=auth.uid() and m.status='activo')
    or exists(select 1 from public.v2_support_grants g where g.restaurant_id=r.id and g.agent_id=auth.uid()))
 loop
  -- El helper instalado decide vigencia/MFA/revocación del permiso de soporte.
  membership:=to_jsonb(public.v2_effective_membership(candidate));
  if membership->>'status'='activo' and lower(btrim(membership->>'role'))=any(allowed_roles) then return true; end if;
 end loop;
 return false;
end $$;
revoke all on function public.v2_billing_metadata_access(uuid) from public,anon,authenticated,service_role;

create or replace function public.v2_billing_exempt(p_restaurant uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when public.v2_billing_metadata_access(p_restaurant)
  then public.v2_billing_exempt_single(public.v2_billing_root(p_restaurant)) else false end;
$$;

create or replace function public.v2_billing_can_write(p_restaurant uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when public.v2_billing_metadata_access(p_restaurant)
  then public.v2_billing_can_write_single(public.v2_billing_root(p_restaurant)) and public.v2_branch_enabled(p_restaurant)
  else false end;
$$;

create or replace function public.v2_trial_access_allowed(p_restaurant uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when public.v2_billing_metadata_access(p_restaurant)
  then not exists(select 1 from public.v2_branches where restaurant_id=p_restaurant and deleted_at is not null)
   and public.v2_trial_access_allowed_single(public.v2_billing_root(p_restaurant))
  else false end;
$$;

-- Cálculos del esquema actual, precedidos por autorización. El error explícito
-- evita que un NULL denegado se interprete como ausencia de límite en un trigger.
create or replace function public.v2_plan_user_limit(p_restaurant uuid)
returns integer language plpgsql stable security definer set search_path='' as $$
begin
 if not public.v2_billing_metadata_access(p_restaurant) then
  raise exception 'Acceso denegado.' using errcode='42501';
 end if;
 return case when public.v2_billing_exempt(p_restaurant) then 2147483647
  else (select case when public.v2_mfa_session_allowed() then (
   select case plan_code when 'basic' then 1 when 'intermediate' then 5 when 'advanced' then 15 else 0 end
   from public.v2_restaurants where id=p_restaurant
  ) else null end) end;
end $$;

create or replace function public.v2_plan_has_schedules(p_restaurant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not public.v2_billing_metadata_access(p_restaurant) then
  raise exception 'Acceso denegado.' using errcode='42501';
 end if;
 return case when public.v2_mfa_session_allowed() then (
  select coalesce((select plan_code in ('intermediate','advanced') from public.v2_restaurants where id=p_restaurant),false)
 ) else false end;
end $$;

revoke all on function public.v2_billing_exempt(uuid),public.v2_billing_can_write(uuid),public.v2_trial_access_allowed(uuid),public.v2_plan_user_limit(uuid),public.v2_plan_has_schedules(uuid) from public,anon;
grant execute on function public.v2_billing_exempt(uuid),public.v2_billing_can_write(uuid),public.v2_trial_access_allowed(uuid),public.v2_plan_user_limit(uuid),public.v2_plan_has_schedules(uuid) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
