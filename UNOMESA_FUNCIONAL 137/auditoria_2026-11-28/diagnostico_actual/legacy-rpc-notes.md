# Revisión de RPC históricas con el diagnóstico actual

Fuente: `upload/diagnostico_2026-11-28.json`, exportado el 29/11/2026 a las 05:16 UTC (28/11/2026 23:16 Guatemala). Se leyeron definiciones y permisos, no filas de negocio. No hubo conexión ni ejecución contra producción.

## Resultado

El archivo contiene las definiciones completas de **225 funciones v2**. Por tanto ya no aplica decir que los cuerpos previamente faltantes no fueron exportados. Eso no equivale a afirmar que se ejecutaron pruebas adversariales integrales de todas ellas: este frente realizó lectura estática de los cuerpos sensibles indicados abajo. No encontró un nuevo acceso directo indebido a reservas, clientes, cotizaciones o reportes de otro negocio.

| Grupo revisado | Control observado |
|---|---|
| `v2_has_role`, `v2_can_read`, `v2_can_operate`, `v2_current_admin` | MFA/sesión y acceso de prueba; membresía activa de auth.uid en restaurante exacto o soporte efectivo de ese restaurante. Los arrays de roles usados por los helpers son fijos. |
| `v2_save_quote`, `v2_save_quote_once`, `v2_save_reservation_quote` | SECURITY INVOKER; autorización operativa del restaurante, comprobación explícita de cliente/cotización/reserva por restaurante, campos permitidos y bloqueo por negocio. Los IDs derivados vuelven a usarse en operaciones dentro de la misma transacción. |
| `v2_list_page` | SECURITY INVOKER y RLS; predicado restaurant_id obligatorio. Recursos/columnas/casts elegidos de listas internas, valores interpolados con `%L` e identificadores con `%I`; no se encontró SQL arbitrario desde filtros. |
| `v2_report_rows`, `v2_all_quotes_report_rows`, `v2_operational_report_rows`, `v2_followup_report_rows` | SECURITY INVOKER, plan y administrador comprobados, filtros por restaurante en fuentes, RLS vigente. |
| `v2_reservation_summary`, `v2_reservation_search_summary`, `v2_nearby_reservations`, `v2_trash_page` | SECURITY INVOKER; restaurante filtrado, RLS y comprobación de acceso o administrador donde corresponde. Área del buscador cercano se resuelve en el mismo restaurante. |
| `v2_import_clients`, `v2_import_reservations`, `v2_import_reservation_warnings` | SECURITY INVOKER; autorización operativa, búsquedas y escrituras limitadas al restaurante. IDs de clientes existentes se resuelven allí. |
| `v2_find_duplicate_client`, `v2_find_or_create_client` | Filtros por negocio y acceso de lectura/operación; no se devuelven nombres de otro negocio por coincidencia de teléfono/correo. |
| `v2_excel_export_access`, `v2_set_team_excel_exports` | SECURITY INVOKER, identidad/membresía activa exacta y administrador para cambiar el permiso. |
| `v2_soft_delete`, `v2_restore_record`, `v2_purge_record` | SECURITY DEFINER: el negocio se deriva del registro objetivo y se autoriza allí; MFA y rol administrador/gerente según operación. No toman un restaurante del cliente como sustituto del propietario del registro. No se ejecutó ninguna de estas funciones. |
| `v2_record_activity`, `v2_transfer_owner` y funciones de administración de plataforma | Registro de actividad exige membresía del actor en el negocio; transferencia exige dueño real y objetivo miembro activo; operaciones globales exigen v2_is_platform_admin, que resuelve una tabla privada por auth.uid. |

## Límites y observaciones

1. `v2_save_quote` permite `area_id` sin validarlo por sí mismo; `save_quote_once` sí comprueba área propia activa. La escritura directa/función antigua conserva el hueco de integridad ya identificado. **SQL75** es la defensa preparada para INSERT o cambios de área; este diagnóstico no demuestra ausencia de referencias históricas inconsistentes.
2. Algunos joins del reporte de empleados siguen IDs de empleado/turno/área sin repetir restaurant_id. Es SECURITY INVOKER con RLS y los guards actuales protegen esas relaciones. Aun así, el catálogo por sí solo no certifica inexistencia de errores históricos previos a guards. Los preflight de SQL73/75 no cubren necesariamente todas las relaciones del núcleo.
3. `v2_restore_record` y `v2_purge_record` no adquieren el mismo bloqueo de fila que soft_delete antes de comprobar permisos, aunque la identidad y restaurante del padre están protegidos por el guard instalado. No se reprodujo una carrera ni un cruce; no atribuirles una garantía transaccional que no se probó.
4. `v2_import_reservations` no tiene el mismo límite de lote interno que `v2_import_reservation_warnings` (5,000) o `v2_import_clients` (500). Es un aspecto de carga/acotación por revisar, no una fuga de otro negocio demostrada. La UI y los timeouts son otras capas y no equivalen a un límite interno explícito de ese RPC.
5. `v2_plan_has_schedules` contiene un acceso a metadatos de plan mediante MFA sin membresía, como `v2_plan_user_limit`; se comunicó al frente de facturación. SQL74 preparado cubre tres booleanos diferentes y no debe presentarse como reparación universal de todos esos helpers.
6. Los cuerpos y ACL actuales permiten cerrar la incertidumbre documental anterior sobre estas funciones, pero todavía faltan pruebas de integración con el esquema completo, configuración API y sesiones reales de un entorno aislado equivalente. No afirmar “ningún dato puede cruzarse” por lectura de catálogo solamente.

## Tope de registros configurable por plan

Existe `v2_guard_resource_limit()` y está activo mediante `v2_resource_plan_limit` en **v2_clients, v2_quotes y v2_reservations** (BEFORE INSERT OR UPDATE, enabled O).

Consulta `v2_plan_limits.max_clients/max_quotes/max_reservations` según `v2_restaurants.plan_code`. Si el límite es NULL, o la cuenta está exenta, no aplica ese tope. Si hay valor, cuenta registros activos del negocio y rechaza inserciones/restauraciones al alcanzarlo; una edición ordinaria de un registro activo conserva su comportamiento.

Esto no es un tope global de PostgreSQL ni contradice la posibilidad de millones de registros repartidos en negocios, pero sí puede ser un límite de producto por cuenta. El diagnóstico no exporta valores de esa tabla. Sus estadísticas muestran estimate0/planner-1 sin análisis, que **no prueban que esté vacía**. Un SELECT de esos cuatro campos de configuración (solo lectura, sin información de clientes) permitiría conocer los límites reales. No modificar esa configuración ni borrar registros.

## Alcance de actuación

Se extrajeron cuerpos SQL a `diagnostic-review/legacy/` para lectura local y se escribió esta nota. No se editó código de ejecución, no se preparó una migración nueva y no se realizó operación alguna sobre datos reales.


## Revisión independiente del SQL74 revisado tras este diagnóstico

**Resultado: sin bloqueos identificados en la revisión de código y pruebas locales.** Se revisó la versión final que incorpora autorización a `v2_plan_user_limit` y `v2_plan_has_schedules`, además de los tres booleanos. Este apartado reemplaza el estado de “pendiente” de esos helpers en la entrega anterior; el cambio sigue preparado localmente, no instalado en producción.

- La excepción de alta inicial exige auth.uid igual al dueño de una raíz y ausencia total de membresías en esa raíz; se comprueban antes sesión y MFA. No autoriza otras empresas ni una membresía inactiva existente. Tampoco altera por sí sola las reglas RLS para acceder a registros.
- Las expresiones que calculan límites de usuarios y acceso a horarios se conservaron; para actor ajeno ahora se lanza 42501, sin usar NULL como posible ausencia de límite interno.
- Las 24 definiciones del fixture `billing-diagnostic-2026-11-28.json` se compararon con `all_function_definitions` del diagnóstico: **24 idénticas, cero diferencias**. Incluyen alta por correo, triggers de pago y límite de miembros, sesión/MFA/soporte y aceptación de invitaciones.
- Leído el nuevo test completo `billing-registration-diagnostic.test.cjs`; el log final `diagnostic-review/billing74-tests.log` registra **21/21 pruebas aprobadas** entre las dos suites.
- La versión anterior de SQL74 reproduce rechazo del primer INSERT de membresía por correo y revierte todo el alta; la revisada permite el alta correcta y mantiene el límite Basic de un usuario.
- El flujo real de invitación es service-only: claim/complete activa la membresía con triggers actuales, mientras el invitado autenticado no puede consultar metadatos ni ejecutar esa RPC antes de activar.
- La cadena actual de soporte/MFA no causa recursión de facturación; expiración/revocación se respeta. También se comprobó exención demo actual, acceso de servicio y rechazo anónimo/helper privado.
- Dos instalaciones conservan las filas y las definiciones previas del finalizador, guards, cálculos *_single y controles de sesión/soporte. La migración solo define funciones/permisos; no contiene DML sobre datos existentes.

Las tablas del ensayo son un esquema mínimo sintético y auth.jwt/auth.uid/auth.role representan el contexto que PostgREST verifica en producción. El ensayo no es una sesión real de Supabase ni una prueba de todo el esquema desplegado. El diagnóstico y los preflight siguen siendo la evidencia necesaria para decidir la instalación sobre el proyecto real, sin modificar sus registros durante la revisión.
