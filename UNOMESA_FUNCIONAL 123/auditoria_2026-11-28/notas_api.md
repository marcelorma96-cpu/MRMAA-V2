# Auditoría de API y aislamiento de cuentas — 28 noviembre 2026

## Alcance y método

Revisión estática de **14 de los 28 archivos de rutas API** de la entrega `UNOMESA_FUNCIONAL.zip` (versión 228), sus controles de autorización y sus ayudantes centrales. Las 14 rutas restantes (cobros, webhooks, activos y solicitudes públicas) las cubre el agente de integraciones. La aplicación accede a reservas, cotizaciones, reportes y horarios principalmente mediante Supabase/RPC desde el cliente; no existen rutas `/api/reports` o `/api/schedules` que sustituyan la revisión de RLS y SQL realizada por los otros agentes.

Se ejecutaron los handlers TypeScript reales, transpilados en Node, con transporte Supabase simulado y UUID sintéticos. No se accedió ni escribió en producción, no se enviaron correos y no se eliminaron datos reales. Estas pruebas demuestran el comportamiento del código HTTP y los filtros que envía; no demuestran las políticas efectivamente desplegadas ni reemplazan pruebas de integración en una base aislada.

## F1 — confirmado y corregido: un administrador podía eliminar una identidad Auth ajena

**Gravedad alta.** En el `DELETE /api/users` original, la comprobación de membresía del usuario objetivo ignoraba un error o resultado vacío. Después de intentar eliminar cero membresías de la sucursal del actor, el endpoint comprobaba si el UUID conservaba otras membresías o negocios propios. Si no tenía ninguno, ejecutaba `auth.admin.deleteUser(user_id)` con privilegios globales.

Condiciones reproducidas: administrador activo del negocio A, sesión válida, UUID conocido de un usuario Auth ajeno que no pertenece a A ni tiene otras membresías o restaurantes propios; por ejemplo, una identidad cuyo registro aún no está completado. **No se demostró que este fallo permita leer reservas del negocio B.** Tampoco debe describirse como eliminación incondicional de cualquier usuario: las comprobaciones globales impedían la eliminación cuando se encontraban otras membresías o propiedad. La falta de vínculo A→objetivo antes de la operación y el uso de borrado Auth global son el defecto confirmado.

Existe además una carrera conceptual en el diseño anterior: contar vínculos y borrar la identidad son operaciones separadas, por lo que otro negocio podría vincular al usuario después del conteo. La corrección evita por completo ese borrado global en este endpoint.

### Prueba antes/después

Los archivos `evidencia/users-route-before.ts.txt`, `evidencia/users-delete-before.json` y `evidencia/users-delete-after.json` preservan la fuente original extraída del ZIP y las llamadas/resultados reales del arnés. Se reejecutaron ambas versiones después del cambio.

| Caso | HTTP | Resultado | Llamada a borrar Auth global |
|---|---:|---|---|
| Handler original, UUID ajeno sin vínculos | 200 | `{ "ok": true }` | Sí |
| Handler corregido, mismo UUID y contexto | 400 | `No se encontró el usuario en esta sucursal. Actualice la lista.` | No |

Reproducción, desde `auditoria_2026-11-28`:

```sh
UNOMESA_USERS_ROUTE_FILE=./evidencia/users-route-before.ts.txt node reproduce-users-delete.cjs
node reproduce-users-delete.cjs
```

Todo el transporte de este arnés es sintético; ambos comandos son locales y no conectan con Supabase.

### Corrección aplicada

Único archivo runtime modificado por esta subauditoría: `app/api/users/route.ts`, función DELETE (líneas 284–329 aproximadamente).

- Rechaza un `user_id` vacío o de tipo incorrecto.
- Exige membresía encontrada sin error, con `user_id` coincidente dentro del restaurante validado del administrador.
- Comprueba errores de conteo antes de eliminar a un administrador activo.
- Condiciona la eliminación por restaurante, usuario, rol y estado leídos; solicita la fila eliminada y exige exactamente una coincidencia.
- **Conserva siempre la identidad Auth global.** Quitar acceso a la sucursal deja de ser una operación de eliminación de cuenta. Si era la última membresía, queda una identidad sin ese permiso; no se borra información asociada a otras cuentas. La eliminación voluntaria de la cuenta propia sigue en `/api/account`, sin cambios.

No requiere migración SQL. No se desplegó. La versión iOS pendiente no fue modificada ni publicada.

### Límite de concurrencia separado de F1

La comprobación de otros administradores activos y la eliminación de membresía siguen siendo dos operaciones. Los predicados de rol/estado evitan borrar un objetivo cuyos permisos cambiaron mientras se procesaba la solicitud; no constituyen una transacción que serialice cambios en varios objetivos ni una revocación concurrente de permisos del actor. Las protecciones SQL del dueño principal deben verificarse en el esquema desplegado. Como endurecimiento, reunir autorización actual, bloqueo del equipo y eliminación en una RPC transaccional. No se introdujo una migración no validada ni se atribuye a F1 una garantía de concurrencia que el parche no proporciona.

## Pruebas ejecutadas

Comando desde `current/UNOMESA_FUNCIONAL`:

```sh
node --test tests/tenant-api-isolation.test.cjs tests/branch-member-lifecycle.test.cjs tests/team-access-api.test.cjs tests/password-settings.test.cjs tests/google-profile-read.test.cjs
```

**28 pruebas aprobadas; 0 fallos.** Registro completo: `api-test.log`.

`tests/tenant-api-isolation.test.cjs` contiene 10 pruebas nuevas que ejecutan handlers/ayudantes reales:

1. UUID de identidad ajena sin negocio: rechazo sin mutaciones.
2. Miembro de negocio B y encabezado de contexto B falsificado: rechazo sin mutaciones.
3. Eliminación autorizada en A: conserva membresía B e identidad global.
4. Última membresía local: conserva identidad global.
5. Lookup ausente, con error, o con datos y error: cierre seguro.
6. Cambio concurrente de rol del objetivo: no elimina ni informa éxito.
7. Fallo al contar administradores o al eliminar: conserva acceso/identidad.
8. Sesión inválida, MFA fallido, rol no administrador o autoeliminación: sin operación de borrado.
9. Productos: cambiar restaurante o enviar ID de producto B desde A no modifica B; producto A autorizado sí se actualiza.
10. Contexto de facturación: valida al actor en el restaurante solicitado y, en sucursales, al propietario/administrador del negocio raíz persistido.

`tests/branch-member-lifecycle.test.cjs` se ajustó al resultado de `.delete().select()` y al comportamiento intencional de conservar Auth. Las otras 3 suites existentes (equipo, contraseña, perfil Google) permanecen sin cambios. El arnés independiente antes/después añade evidencia de que la prueba no supone un fallo inexistente en el original.

## Cobertura de rutas

| Ruta | Controles examinados y conclusión de esta revisión |
|---|---|
| `/api/users` | Actor obtenido con Auth, MFA y membresía activa exacta; catálogo solo del restaurante; Auth se consulta únicamente para miembros listados. POST/PATCH delimitan objetivos y sucursales. DELETE presentaba F1, corregido. |
| `/api/account` | Actor verificado; transferencia limitada al restaurante y RPC autorizada; sucursal no transfiere dueño del padre. Eliminación propia usa el `user.id` verificado, no un objetivo recibido en body. |
| `/api/products` | Contexto y capacidad de escritura con cliente del usuario; cambios filtran ID y restaurante a la vez. RLS permanece vigente; probado A/B. |
| `/api/assistant` | Membresía exacta; cuota vinculada a actor/restaurante; respuestas y solicitudes acotadas por restaurante/request. El proveedor recibe pregunta/historial proporcionados por el usuario e instrucciones estáticas, sin herramientas para consultar negocios. |
| `/api/branches` | Facturación/raíz derivadas de registros persistidos y permisos verificados; RPC controla trabajos de sucursales. Lectura/progreso se limita a raíz autorizada. |
| `/api/branches/worker` | Operación global gated por secreto de cron no vacío y comparación segura; trabajo y origen/destino se obtienen de registros controlados. |
| `/api/invitation` | Usuario Auth verificado, invitaciones solo de ese usuario; hash del token comparado en tiempo constante, claim/complete RPC. Metadata solo selecciona entre membresías ya coincidentes. Contraseña afecta al actor verificado. |
| `/api/security/password` | Sesión propia, vigencia, MFA y modo proveedor comprobados. Cambio de contraseña reenvía credenciales actuales al Auth del actor; no usa reset administrativo a otro usuario. Suite existente aprobada. |
| `/api/security/email` | Cambio propio con verificaciones de sesión/códigos. Notificaciones de soporte requieren administrador del restaurante y grant coincidente; resolución exige actor de soporte/agente asignado. |
| `/api/register` | Perfil/estado del usuario y proveedor verificados; no usa `body.user_id` o `body.restaurant_id` como identidad autorizante. |
| `/api/auth/google/profile` | Perfil asociado al usuario/sesión del proveedor verificado. Se conserva el estado de fallos de autenticación; pruebas existentes aprobadas. |
| `/api/auth/apple/session` | Intercambio firmado, nonce e identidad `sub` correspondiente; sesión resultante de la identidad verificada, sin lectura de otro negocio. |
| `/api/maintenance` | Secreto de cron obligatorio para operaciones globales; borrado por retención desactivado salvo flag explícito. Verifica otros vínculos antes de limpieza de identidades. No se invocó. |
| `/api/locale` | No expone información tenant; selección de idioma. |

Ayudantes revisados: `lib/billing-server.ts`, `lib/team-access-server.ts`, `lib/account-access.ts`, `lib/branch-server.ts`, `lib/mfa.ts`, `lib/server-scale.ts`, `lib/permissions.ts`; también `next.config.mjs` y `vercel.json`.

## Observaciones verificadas y límites generales

- Los clientes Auth se construyen por solicitud; no se encontró cliente global mutable compartiendo credenciales de usuario. Los valores `restaurant_id` del cliente se validan mediante membresía, no se consideran autorización por sí solos.
- `billingContext` no acepta actor del body y verifica membresía propia tanto en la sucursal solicitada como en la raíz cuando corresponde. Las pruebas incluyen raíz ajena y sucursal ajena.
- `next.config.mjs` aplica `Cache-Control: private, no-store` en `/api/:path*`. No se encontró una caché compartida de respuestas privadas en estas rutas. Las páginas públicas quedan en la revisión de integraciones.
- `permissionsFor` depende de rol/estado de la membresía, no de `user_metadata`. El helper cliente `requirePermission` mejora la UI; la seguridad de acceso directo depende de RLS/SQL.
- El snapshot real del 29 de octubre contiene `v2_mfa_session_allowed()` con rechazo cuando `v2_session_alive()` es falso, confirmado por la auditoría RPC. Por ello la ausencia de una segunda llamada explícita a session_alive en algunos handlers no constituye un bypass demostrado. Debe comprobarse que producción conserva esa función y sus overlays.
- La identidad Auth es compartida por diseño cuando una persona accede a varios negocios. Algunos ajustes de nombre/idioma en `user_metadata` son globales a esa identidad; los datos propios del negocio deben continuar en membresías/filas con `restaurant_id`. No se observó por esto una lectura de reservas ajenas.
- El cleanup de identidad recién creada después de una invitación fallida sigue siendo diferente del DELETE arbitrario: se limita al usuario creado en esa operación. Como endurecimiento futuro conviene revisar su carrera de conteo/borrado; no se reprodujo un ataque equivalente ni se cambió ese flujo.
- Las comprobaciones de API con service_role importan porque evitan RLS; la ausencia de fallos adicionales en esta revisión no certifica que cada despliegue o RPC sea seguro. El esquema actual real, grants, claves, configuración y pruebas cruzadas sobre dos tenants aislados requieren verificación antes de afirmar “ningún dato puede cruzarse”.

## Archivos entregados al coordinador

- Runtime: `current/UNOMESA_FUNCIONAL/app/api/users/route.ts`.
- Pruebas: `current/UNOMESA_FUNCIONAL/tests/tenant-api-isolation.test.cjs` (nuevo), `current/UNOMESA_FUNCIONAL/tests/branch-member-lifecycle.test.cjs` (ajustado).
- Evidencia: `reproduce-users-delete.cjs`, `evidencia/users-route-before.ts.txt`, `evidencia/users-delete-before.json`, `evidencia/users-delete-after.json`, `api-test.log`, este documento.

La persistencia del paquete final y del informe la realiza el coordinador; este agente solo escribió dentro de `deep-audit`.
