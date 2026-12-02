> Actualización: ya se recibió el diagnóstico actual de225funciones completas. Consultar INFORME.md y diagnostico_actual/. SQL74 fue revisado y ahora protege también los helpers de planes. Los valores de topes de registros por plan se comprobarán con el nuevo preflight. Las limitaciones históricas que siguen abajo describen la auditoría anterior.

# Auditoría de RPC y funciones SQL — 28 noviembre 2026

## Alcance y evidencia

- Fuente de aplicación: `current/UNOMESA_FUNCIONAL`, SQL 33–72. Inventario de última definición explícita por nombre: **115 funciones, 104 SECURITY DEFINER**; todas fijan `search_path`. El inventario no representa sobrecargas ni funciones renombradas dinámicamente como nombres nuevos independientes.
- Inventario histórico del 29 octubre: **203 funciones**, permisos por rol y huella de definición. Contiene cuerpos completos de **67** funciones seleccionadas. Combinando fuentes actuales y esas definiciones, **84 de las 203 funciones históricas siguen sin cuerpo disponible**; incluye `v2_save_quote`, `v2_save_quote_once`, `v2_save_reservation_quote`, `v2_report_rows`, `v2_finish_registration`, varios import/export y helpers de acceso/soporte. La instalación completa antigua de septiembre no certifica sus implementaciones posteriores.
- El snapshot de octubre es evidencia histórica, no consulta al estado actual de producción. Se requiere diagnóstico actualizado con TODOS los cuerpos `v2_*`, ACL, RLS y triggers. El agente de esquema incorporó esa extracción al diagnóstico de solo lectura.
- Ninguna conexión ni escritura a producción. Todos los registros de pruebas son sintéticos y las bases PGlite se destruyen al finalizar. No se ejecutó la instalación completa histórica sobre datos reales.

## Hallazgo confirmado y corrección preparada

**RPC-01 — exposición limitada de metadatos de facturación y límite de usuarios (baja).** `v2_billing_can_write(uuid)` y los wrappers relacionados permitían a una sesión verificada del negocio A consultar indicadores de otro negocio B proporcionando su UUID. El `_single` histórico comprobaba MFA, pero no pertenencia al negocio. La prueba de reproducción muestra `true` con B vigente y `false` tras suspender B. No demuestra lectura de clientes, reservas o importes ni modificación del negocio ajeno.

Reproducción: `reproduce-billing-metadata.cjs`, con wrappers exactos SQL56 y cuerpos `_single` del snapshot. MFA modelado como sesión válida. Ejecutó correctamente antes del parche.

Corrección: `74_AISLAMIENTO_METADATOS_FACTURACION.sql`, nueva migración limitada a funciones/permisos; no modifica ni elimina filas. Mantiene exactamente el cálculo instalado de `v2_billing_exempt`, `v2_billing_can_write` y `v2_trial_access_allowed` detrás de un helper privado:

- Servicio: únicamente JWT verificado con `auth.role()='service_role'`; no usa `current_user` de SECURITY DEFINER como autorización.
- Usuario: identidad, sesión vigente, MFA permitido y membresía efectiva activa de rol admitido.
- Sucursales: miembro activo de una sucursal no eliminada puede consultar los booleanos de su propia raíz necesarios para facturación compartida. Esto no concede acceso a otras sucursales sin membresía/grant.
- Sucursal archivada: conserva lectura previa de SQL57, incluso si raíz exenta tiene trial vencido; `branch_enabled` sigue impidiendo escritura. Se corrigió una primera versión que restringía demasiado este caso y la regresión se reprodujo en prueba.
- Soporte: delega la vigencia del grant al helper efectivo instalado; no inventa autorización basada en parámetros del cliente.
- Helper revocado a public/anon/authenticated/service_role; solo los wrappers lo invocan como propietarios de función. Wrappers conservan execute para authenticated/service_role, nunca anon.
- Cron revisado por otro agente: Vercel `/api/maintenance` emplea cliente Supabase de servicio. No se añadió bypass para SQL manual sin JWT ni se encontró un pg_cron actual que lo necesite.

**Pendiente confirmado en legado:** el cuerpo histórico de `v2_plan_user_limit(uuid)` expone el límite asociado al plan a una sesión ajena: usa `plan_code` por ID y MFA sin membresía. SQL74 NO modifica esta función: el trigger de límite de miembros la utiliza antes del primer INSERT de membresía y falta el cuerpo completo del finalizador de registro por email. Se conservan sus reglas hasta obtener el diagnóstico y probar esa cadena real, evitando un cambio incompleto en controles internos. `v2_plan_has_schedules` tiene inventario/ACL pero no cuerpo completo actual; necesita diagnóstico. SQL74 no afirma cerrar todas las posibles exposiciones del legado.

## Aislamiento revisado sin IDOR de registros confirmado

- Planos y reservas: authorizer vigente SQL47 valida sesión, acceso y roles; SQL61 filtra IDs de reserva/cotización/cliente/área por restaurante, controla revisión y usa campos explícitos al guardar reservas. Payload con `id`, `restaurant_id`, `quote_id` o `deleted_at` ajenos no cambia identidad/negocio/vínculo/borrado.
- Áreas múltiples: IDs de área ajenos rechazados en RPC61. Esto no equivale a certificar escrituras REST directas; guard histórico no cubre todos los arrays `area_ids` y el agente de esquema lo documentó y preparó SQL75 para nuevas selecciones y cambios de áreas. SQL75 no se ha instalado en producción.
- Seguimiento de eventos SQL49 y vinculación revisada SQL66: autorización previa, evento y tarea del mismo restaurante/grupo, revisiones y transacciones. IDs de eventos/tareas de B no se devuelven ni modifican desde A.
- Página pública SQL50/51/57: lectura anónima deliberada solo de contenido publicado; escritura de solicitudes es exclusiva de servicio, el slug resuelve el negocio; las rutas de gestión validan negocio. Helpers/tablas privados sin acceso directo del cliente.
- Billing Apple/Google SQL55 y sucursales SQL56–58: funciones administrativas con UUID de actor solo otorgadas a servicio; vínculo de compra externo inmutable por negocio, comprobación de propietario y lease, selección de miembros del mismo grupo. Datos de ramas se copian con IDs nuevos.
- Horarios SQL69–72: autorización, pertenencia de empleados/turnos/áreas, escrituras acotadas a restaurante, recibos de acción con actor y restaurante, reversión total ante cambios posteriores; locks y revisiones no permiten deshacer acción de otro usuario/negocio.
- Sesiones: `v2_session_alive` depende de sesión+usuario JWT; actualización no revive sesión revocada. El helper MFA histórico incluye sesión viva; ausencia de llamada adicional explícita en algunas APIs no demuestra por sí sola bypass.
- Funciones anónimas históricas SECURITY DEFINER: `v2_public_page` deliberadamente pública; tres funciones tipo trigger tienen ACL pública, pero su retorno trigger impide llamarlas como RPC ordinaria. No se clasificaron falsamente como fugas.
- `v2_activate_my_membership` antiguo existe en inventario histórico, pero `authenticated_execute=false` y `anon_execute=false`: no es un bypass de invitación expuesto según esa evidencia.

## Pruebas y límites

1. `tests/rpc-tenant-isolation.test.cjs`: actores A/B reales de fixture, lector, operador, anon, sesión revocada; parámetros restaurante e IDs ajenos; alteración de campos de identidad en JSON; snapshots sin cambios tras rechazos; ACL de tablas y helpers. Usa migraciones reales43–47/49/54/60/61/66 con contrato base de membresía/billing modelado explícitamente.
2. Suite relacionada: **50/50**, `rpc-tests.log`; incluye eventos, áreas múltiples, enlaces, horarios/deshacer, sucursales, cobros y borde público. Este conteo incluye el nuevo test de RPC y sus subpruebas; no debe sumarse indiscriminadamente al total general del repositorio.
3. SQL74: **9/9**, `billing-metadata-tests.log`. Instala dos veces sin cambiar filas; A/B, administrador/operador, membresía de sucursal→raíz, sibling negada, MFA/sesión, grant soporte vigente/expirado/revocado, archivada/trash, trial vencido/vigente, servicio/anon/ACL privados. Compara `account_billing` antes/después para usuario legítimo.
4. Bootstrap Google y Apple usa funciones reales SQL33/40/41/64 con usuarios sintéticos sin membresía; llamada de servicio crea negocio+miembro antes de que el usuario consulte facturación/trial. El flujo completo de email `v2_finish_registration` tiene cuerpo faltante y no queda certificado por esas pruebas.
5. Fixture `billing-installed-access.json` conserva cuerpos exactos `_single`, membresía efectiva y wrappers del snapshot/SQL56/57. MFA/sesión e implementación de `v2_support_role` son contratos modelados; no se certifica la cadena completa real de producción ni ausencia de dependencia recursiva dentro del cuerpo soporte faltante.
6. Regresión de rutas/cobros/registro existentes: **35/35**, `billing-route-regression-tests.log`. Sus fixtures de cobros no instalan SQL74; acreditan regresión del paquete, mientras la prueba9/9 anterior cubre la migración integrada.
7. Revisión independiente de SQL74 por `public_integrations_audit`: aprobada sin bloqueos tras conservar lectura archivada. El parche está preparado y validado localmente, NO desplegado.

## Archivos

- `current/UNOMESA_FUNCIONAL/74_AISLAMIENTO_METADATOS_FACTURACION.sql`
- `current/UNOMESA_FUNCIONAL/tests/rpc-tenant-isolation.test.cjs`
- `current/UNOMESA_FUNCIONAL/tests/billing-metadata-isolation.test.cjs`
- `current/UNOMESA_FUNCIONAL/tests/fixtures/billing-installed-access.json`
- `current/UNOMESA_FUNCIONAL/tests/fixtures/billing-bootstrap-functions.json`
- `rpc-tests.log`, `billing-metadata-tests.log`, `billing-route-regression-tests.log`, `reproduce-billing-metadata.cjs`

No se puede prometer que ningún dato se cruce en toda la estructura basándose solo en estas fuentes. La conclusión respaldada es que las rutas SQL actuales probadas rechazan los cruces adversariales cubiertos; existe una corrección puntual preparada para metadatos y siguen pendientes diagnóstico vivo y revisión del legado faltante.
