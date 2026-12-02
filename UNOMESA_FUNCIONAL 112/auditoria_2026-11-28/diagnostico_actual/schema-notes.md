# Esquema instalado y comprobación previa — 28 noviembre 2026

Fuente: CSV proporcionado por Marcelo, columna `diagnostico`, generado el 29/11/2026 a las 05:16:06 UTC (28/11 a las 23:16:06 de Guatemala). Se revisó el archivo local y el ZIP 230 recuperado. No hubo conexión ni escrituras en la base real.

## Resultado

El diagnóstico es válido y contiene el catálogo completo solicitado: 63 tablas v2, 90 políticas public/storage/realtime, 192 índices, 267 restricciones, 125 triggers y 225 funciones v2 con sus cuerpos. Los 192 índices están válidos/listos y las 267 restricciones marcadas validadas. Todas las 63 tablas v2 tienen RLS; los roles anon/authenticated no tienen BYPASSRLS ni CREATE en public. Esto apoya el diseño pero no prueba por sí solo cada ruta SECURITY DEFINER.

Hay 64 relaciones públicas y todas son tablas; no se encontraron vistas públicas en esta captura. De 225 funciones v2, 184 son SECURITY DEFINER y todas fijan search_path. La función pública adicional `rls_auto_enable` es un event_trigger con ruta pg_catalog; no es una RPC de datos ordinaria. Las otras funciones v2 ejecutables por anon, aparte de la página pública deliberada, tienen retorno trigger; no se interpretan falsamente como consultas anónimas de registros.

Las tablas privadas de plano, tareas, buzón y recibos/versiones de horarios mantienen RLS y carecen de permisos directos SELECT/INSERT/UPDATE/DELETE para anon/authenticated. Las políticas del núcleo filtran restaurantes mediante `v2_accessible_restaurants`, y los ítems de cotización resuelven al padre autorizado. Las políticas restrictivas de MFA siguen presentes. Las de Storage verifican el UUID de carpeta con `v2_current_admin`; el archivo no incluye flags actuales de buckets, por lo que no certifica privacidad de URLs públicas.

## Compatibilidad de SQL73 y SQL75

Se leyeron los dos archivos entregados y se contrastaron sus prerrequisitos con el catálogo actual:

- `v2_guard_tenant_reference()` está instalada, con 9 triggers BEFORE INSERT OR UPDATE habilitados, entre ellos los de cotizaciones, reservas y áreas de reservas.
- El guard congela id/restaurant_id y comprueba pertenencia de padres. Su cuerpo actual coincide exactamente con el fixture histórico ya probado.
- Existen las cuatro tablas privadas y los padres necesarios para SQL73. Sus claves y columnas de relación son UUID y coinciden con los argumentos de los triggers nuevos.
- Para SQL75, id/restaurant_id son UUID en los tres padres requeridos, y cotizaciones/reservas tienen area_id UUID y area_ids UUID[]. El guard actual de áreas impide trasladarlas a otro negocio cambiando identidad.
- Las dos funciones nuevas `v2_guard_private_tenant_reference` y `v2_guard_event_area_tenant` faltan porque SQL73/75 aún no están instaladas. Son precisamente las dos entradas de `missing_static_rpc_names`; no significan datos borrados o instalación incompleta anterior.
- No se observó bloqueo de compatibilidad estructural para SQL73/75. Sigue siendo necesario revisar los contadores de referencias existentes antes de instalar 73: ese guard valida también actualizaciones futuras de filas históricas inconsistentes.
- Las tablas y funciones del módulo Deshacer en Horarios están presentes. No hay motivo para volver a ejecutar SQL72 por esta revisión.

No se ha afirmado que haya cero cruces de datos existentes: el primer diagnóstico contiene estructura, no esos conteos. La revisión de SQL74 y de las funciones de registro/facturación está en el otro frente.

## Tabla legada `public.reservas`

Existe una tabla adicional `reservas`, distinta de `v2_reservations`. Tiene RLS activo y una sola política `reservas_insert` para anon/authenticated con WITH CHECK true. No tiene políticas SELECT/UPDATE/DELETE, por lo que esos permisos de tabla no bastan para leer o cambiar filas vía RLS. Sí admite inserciones anónimas que cumplan sus restricciones/estructura; hay además permisos amplios TRUNCATE/REFERENCES/TRIGGER que no son necesarios para las operaciones de la aplicación revisada. No se demostró una vía REST para ejecutar TRUNCATE ni una lectura ajena a través de esta tabla.

No se encontraron llamadas estáticas a `.from('reservas')`, `/rest/v1/reservas` ni `public.reservas` en los archivos fuente del ZIP. Eso no prueba que una web externa antigua no la use. El diagnóstico original no contiene columnas/constraints/triggers de esta tabla porque esas secciones se limitaban a v2. Por eso no se debe eliminar ni revocar su entrada a ciegas; el nuevo preflight recoge sus metadatos y código de triggers, sin leer filas de reservas.

## Nueva comprobación única de solo lectura

Archivo: `scripts/preflight_aislamiento_actual_2026-11-28.sql`.

Devuelve una sola celda JSON `comprobacion` con:

- Quince contadores: cinco relaciones privadas del SQL73, siete relaciones de clientes/cotizaciones/personal/horarios, dos selecciones de áreas de eventos y una selección de áreas de turnos.
- Cada contador distingue padres inexistentes de padres pertenecientes a otro negocio. En arrays se cuentan eventos/turnos, no UUID; una misma fila puede tener ambos problemas.
- Configuración global de límites por plan: plan_code, max_clients, max_quotes y max_reservations. Se consulta porque el guard de recursos está instalado; las estadísticas aproximadas de la tabla no acreditan que esté vacía ni que todos sus límites sean null.
- Metadatos de public.reservas: columnas, defaults, constraints, ACL/RLS, políticas y triggers con su definición. No obtiene filas de esa tabla. El código interno puede contener literales y debe revisarse antes de compartir.

BEGIN READ ONLY; timeout 15 s; lock_timeout 1 s; ROLLBACK. No ejecuta funciones de negocio, no instala las migraciones, no repara ni borra registros. Un error/timeout no equivale a cero cruces. El resultado es una captura puntual; no certifica otras relaciones ni la carga concurrente.

Prueba nueva `tests/preflight-current-isolation.test.cjs`: **2/2 aprobadas**. Fixture de base sintética independiente. Comprueba quince ceros con tablas vacías; luego crea cruces/huérfanos ficticios y comprueba conteos separados, límites por plan y metadatos; asegura que no se ejecuta un trigger legado con efecto deliberadamente prohibido, no aparecen nombres/UUID de filas y los datos permanecen idénticos. Registro: `diagnostic-review/preflight-test.log`.

Ninguna acción de esta revisión modificó información comercial real ni cambió la configuración de producción.
