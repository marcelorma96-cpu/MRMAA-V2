# Revisión de facturación contra el diagnóstico actual

Fuente: archivo CSV entregado por Marcelo; JSON generado el 29/11/2026 a las 05:16 UTC (28/11/2026, 23:16 en Guatemala). Se leyeron definiciones/permisos del archivo, sin conexión ni operaciones en producción.

## Resultado importante: el SQL74 anterior necesitaba una corrección antes de instalarse

El diagnóstico actual muestra la cadena completa que antes faltaba:

1. `v2_finish_registration()` (alta por correo, autorizada a `authenticated`) crea una raíz con `owner_id=auth.uid()` y luego inserta su primera membresía.
2. `v2_members` tiene `BEFORE INSERT` `v2_member_plan_limit` y `v2_paid_write`.
3. `v2_guard_paid_write()` conserva `auth.uid()` dentro de la RPC y llama `v2_billing_can_write()`.
4. El gate del SQL74 entregado previamente requería una membresía efectiva activa antes de evaluar el trial. En ese momento la primera membresía todavía no existe: el alta se rechaza.

La prueba local reproduce el defecto usando las funciones actuales exactas: el finalizador funciona antes de SQL74, falla después de instalar la versión anterior, y la operación fallida se revierte completa sin dejar un restaurante o intención parcialmente consumida. No se hizo esta prueba en cuentas reales.

**Debe usarse la revisión corregida de SQL74, no el archivo de las entregas anteriores.** Los tres wrappers todavía instalados en el diagnóstico son los originales sin gate; SQL74 no estaba instalado cuando se exportó.

## Corrección preparada en `74_AISLAMIENTO_METADATOS_FACTURACION.sql`

- Conserva la comprobación inicial de sesión y MFA, y el bypass exclusivamente para JWT `service_role`.
- Conserva membresías activas, soporte efectivo y raíz compartida de sucursales activas/archivadas no eliminadas.
- Añade un caso de alta inicial: la raíz debe pertenecer al `auth.uid()` verificado y no tener **ninguna** membresía. Permite evaluar el cálculo real, no fuerza un trial/exención válido. No reactiva una membresía inactiva existente ni permite consultar otro propietario.
- El helper sigue privado; no se expone al cliente ni usa `current_user` como actor.
- Conserva las calculadoras `_single` instaladas, incluidas las exenciones de demostración del esquema actual.
- Ahora protege también `v2_plan_user_limit` y `v2_plan_has_schedules`. Ambos tenían exposición de metadatos ajenos confirmada en el diagnóstico. Los cálculos de límites y plan son iguales a los instalados; un actor no autorizado recibe error `42501`, evitando que un NULL se use como ausencia de límite en un trigger.
- No modifica los cuerpos instalados de `v2_finish_registration`, `v2_guard_member_limit`, `v2_guard_paid_write`, MFA, soporte o los `_single`.
- La instalación contiene únicamente funciones y permisos dentro de una transacción; no actualiza, borra ni repara registros existentes.

Las invitaciones actuales no requieren ampliar acceso a usuarios `invitado`: `v2_team_invitation` y la antigua `v2_activate_my_membership` son solo de servicio. Se comprobó `claim → complete` con el helper real y los triggers; antes de activar, el invitado autenticado no puede consultar los metadatos.

## Dependencias actuales y recursión

`v2_effective_membership → v2_support_role → v2_mfa_session_allowed → v2_is_support_agent/v2_session_alive` no entra en facturación. La cadena de soporte real se ejercitó con MFA verificado y grant revocado, sin recursión. `v2_billing_can_write_single` y `v2_trial_access_allowed_single` llaman a `v2_billing_exempt(root)`; el gate conserva el acceso requerido a la raíz de la misma empresa. Las sucursales archivadas conservan lectura y exención, sin escritura.

El diagnóstico incluye las 24 definiciones usadas por el nuevo fixture; el revisor independiente comparó sus cuerpos byte por byte con el archivo actual. Las tablas, identidades, JWT modelados y filas de pruebas son sintéticos. No constituye un test contra una sesión real de Supabase.

## Pruebas

Comando desde el proyecto:

```sh
node --test tests/billing-registration-diagnostic.test.cjs tests/billing-metadata-isolation.test.cjs
```

**21 pruebas aprobadas, cero fallos, cero omitidas.** Log: `diagnostic-review/billing74-tests.log`.

Cobertura: reproducción del SQL74 anterior, alta real por correo antes/después, instalación doble sin cambios en filas, preservación de funciones no objetivo, límite Basic de una membresía todavía aplicado, propietario inactivo sin otro acceso válido, propietario de raíz vacía con trial vencido/MFA faltante/sesión revocada, empresas A/B, operador, sucursal/raíz/sibling, lectura archivada, invitación por servicio, soporte real revocable, exención demo actual, anonimato y ejecución del helper privado.

La suite anterior mantiene el alta Google/Apple real por servicio. Las pruebas son complementarias a la auditoría general; sus conteos no deben sumarse sin distinguir solapamientos.

Revisión independiente de `/root/live_legacy_rpc_review`: sin bloqueos en código y pruebas finales. La compatibilidad de funciones y esquema queda comprobada para las dependencias revisadas; los preflight de referencias de SQL73/75 siguen siendo pasos separados y no están incluidos en este diagnóstico de metadatos.

## Archivos propios cambiados

- `74_AISLAMIENTO_METADATOS_FACTURACION.sql` (revisión corregida).
- `tests/billing-metadata-isolation.test.cjs` (prerrequisitos/casos de planes).
- `tests/billing-registration-diagnostic.test.cjs` (nuevo).
- `tests/fixtures/billing-diagnostic-2026-11-28.json` (definiciones seleccionadas, sin filas de negocio).

No se modificó otro SQL, la aplicación web, los proyectos nativos ni datos reales.
