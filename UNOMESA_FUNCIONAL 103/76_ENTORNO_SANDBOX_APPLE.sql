-- SOLO en el proyecto NUEVO y vacío destinado a sandbox.unomesa.com, una vez
-- instalado el esquema de UnoMesa. Sustituir las dos referencias de proyecto.
-- Es un marcador de este proyecto, no una migración para producción.
BEGIN;
DO $provision$
DECLARE
  sandbox_ref constant text := 'REEMPLAZAR_REF_SANDBOX';
  production_ref constant text := 'REEMPLAZAR_REF_PRODUCCION';
  stored record;
BEGIN
  IF sandbox_ref !~ '^[a-z0-9]{20}$' OR production_ref !~ '^[a-z0-9]{20}$' OR sandbox_ref=production_ref THEN
    RAISE EXCEPTION 'Se requieren dos referencias de proyecto Supabase válidas y distintas';
  END IF;

  -- Serializar el alta y bloquear altas de autenticación o de negocios durante
  -- la comprobación de proyecto vacío. Un reintento sólo verifica las marcas.
  PERFORM pg_catalog.pg_advisory_xact_lock(4190376076);
  IF pg_catalog.to_regclass('public.v2_apple_sandbox_marker') IS NULL THEN
    LOCK TABLE auth.users, public.v2_restaurants IN SHARE MODE;
    IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.v2_restaurants) THEN
      RAISE EXCEPTION 'Sólo se puede habilitar un proyecto nuevo sin cuentas ni restaurantes';
    END IF;
    CREATE TABLE public.v2_apple_sandbox_marker (
      singleton boolean PRIMARY KEY CHECK (singleton),
      sandbox_project_ref text NOT NULL CHECK (sandbox_project_ref ~ '^[a-z0-9]{20}$'),
      production_project_ref text NOT NULL CHECK (production_project_ref ~ '^[a-z0-9]{20}$'),
      CHECK (sandbox_project_ref <> production_project_ref)
    );
    INSERT INTO public.v2_apple_sandbox_marker(singleton,sandbox_project_ref,production_project_ref)
    VALUES (true,sandbox_ref,production_ref);
  ELSE
    SELECT * INTO STRICT stored FROM public.v2_apple_sandbox_marker;
    IF stored.sandbox_project_ref IS DISTINCT FROM sandbox_ref OR stored.production_project_ref IS DISTINCT FROM production_ref THEN
      RAISE EXCEPTION 'El marcador existente está asociado a otros proyectos';
    END IF;
  END IF;
END;
$provision$;

ALTER TABLE public.v2_apple_sandbox_marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.v2_apple_sandbox_marker FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.v2_apple_sandbox_environment() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pg_catalog.jsonb_build_object(
    'site_origin', 'https://sandbox.unomesa.com',
    'sandbox_project_ref', m.sandbox_project_ref,
    'production_project_ref', m.production_project_ref
  ) FROM public.v2_apple_sandbox_marker AS m WHERE m.singleton;
$$;
REVOKE ALL ON FUNCTION public.v2_apple_sandbox_environment() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v2_apple_sandbox_environment() TO service_role;
COMMIT;
