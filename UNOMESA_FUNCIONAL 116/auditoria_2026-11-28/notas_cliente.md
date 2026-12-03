# Auditoría de aislamiento en cliente y dependencias — 28 noviembre 2026

Fuente revisada: `current/UNOMESA_FUNCIONAL`, comparada con `source/UNOMESA_FUNCIONAL.zip`. Trabajo local; ninguna petición a cuentas reales, cambio en producción, limpieza de registros ni publicación móvil.

## Resultado

No se reprodujo una mezcla de datos entre usuarios o restaurantes en la capa cliente revisada. Esto no demuestra que toda la plataforma esté libre de cruces: PostgreSQL/RLS, funciones privilegiadas, endpoints, archivos y configuración realmente instalada necesitan su auditoría independiente. El navegador no constituye una frontera de autorización y no sustituye RLS.

Se encontró una dependencia de producción con avisos de seguridad: Next 16.4.3. Se actualizó de forma acotada a **16.4.6**. `npm audit --omit=dev --json` pasó de **1 dependencia vulnerable / 7 avisos moderados** a **0 vulnerabilidades reportadas**. La ausencia de avisos npm tampoco equivale a una certificación de seguridad.

## Evidencia de aislamiento

| Superficie | Comportamiento verificado | Evidencia |
| --- | --- | --- |
| Entrada de cuenta | Auth `getUser()` debe coincidir con el usuario esperado; membresía activa se obtiene de PostgreSQL; la respuesta de facturación debe coincidir con el restaurante autorizado | `lib/account-access.ts` |
| Sucursal recordada | La preferencia local está separada por usuario y no otorga acceso; una preferencia a un restaurante ajeno se descarta y se busca una membresía válida | `lib/branches.ts`; nuevas pruebas |
| Usuario/sucursal anteriores | Dashboard está identificado por `usuario:restaurante`; cambiarlo desmonta formularios y estado anteriores | `components/home-entry.tsx:644`; pruebas React reales |
| Respuestas tardías | Generaciones y AbortController invalidan cargas anteriores; una respuesta de la primera cuenta o sucursal no reemplaza la selección más reciente | `components/home-entry.tsx:165`, `:298`, `:460`, `:534`; nuevas pruebas |
| Sesión/MFA | La superficie está identificada por usuario y session_id; cambio de identidad/sesión la descarta; verificaciones tardías no recuperan acceso | `components/mfa-settings.tsx:181`, `:229`; pruebas existentes |
| Offline | Conserva únicamente una superficie previamente verificada de la misma sesión bajo bloqueo de interacción; entrada inicial offline no muestra contenido privado | `components/mfa-settings.tsx`; pruebas React/DOM y transición |
| Listas/plano | Cola cancelable por alcance; parada descarta resultados tardíos; falla temporal no mezcla una respuesta de otra consulta | `lib/list-query.ts`; `tests/initial-read.test.cjs`, `tests/floor-offline-read.test.cjs` |
| Realtime | Canal privado por restaurante, autenticado antes de abrir; payload incluye versión/restaurante/tabla permitida y se valida; cleanup cambia generación; mensaje no contiene filas de negocio | `lib/restaurant-sync.ts`, `components/restaurant-sync.tsx`; `tests/extended-sync.test.cjs` |
| Atrás del navegador | History contiene identificadores de navegación; los objetos privados de cotización permanecen en Map local de la instancia y se valida su propietario | `components/dashboard.tsx:323` |
| Permisos | Roles proceden de membresías de BD; user_metadata se usa para preferencias/onboarding/presentación, no para otorgar roles de negocio | `lib/permissions.ts`; nueva prueba de metadatos manipulados |

## Almacenamiento y cachés

- Navegador: tokens de Auth en sessionStorage. App: tokens en localStorage con prefijo `unomesa-app:` para persistir entre aperturas. Las preferencias de vista se separan por restaurante; sucursal recordada por usuario; onboarding por usuario+restaurante.
- Preferencias globales de tema, idioma, moneda y pestaña no contienen registros comerciales. Las observaciones de impresión de horarios se guardan por restaurante, y por ello dos usuarios autorizados del mismo restaurante que utilicen la misma pestaña pueden ver la misma preferencia local. No se encontró una clave compartida con reservas/clientes de distintos restaurantes.
- El cierre invalida la superficie de forma síncrona. En fallback de cierre, se impide que una actualización tardía vuelva a escribir credenciales y se navega a ingreso.
- No se encontró service worker, IndexedDB ni caché global de registros privados en el código de la app revisado. Las respuestas API llevan `Cache-Control: private, no-store`. El cache de React en página pública está acotado a slug público y usa fetch no-store.
- No se encontraron referencias a secretos de servicio en módulos cliente: la clave pública Supabase anon/publishable es pública por diseño; service-role/SMTP/OpenAI/proveedores se usan en código servidor. Esto es una revisión de código, no una inspección de valores desplegados o del bundle de producción existente.

## Dependencia Next

Fuentes primarias consultadas:

- https://nextjs.org/blog/november-2026-security-release
- https://github.com/vercel/next.js/security/advisories/GHSA-mfr8-8qww-v76h
- https://github.com/vercel/next.js/releases/tag/v16.4.5

El aviso de 3 noviembre fija 16.4.5 como parche mínimo. Los avisos incluyen cruces de caché y otras condiciones de disclosure. En este proyecto no se encontraron `cacheComponents`, `unstable_cache`, directivas `use cache`, uso de `next/image` ni `runtime='edge'`; por tanto no se ha demostrado explotación de esos caminos en UnoMesa. Se elimina de todas formas la versión afectada con el parche 16.4.6, sin afirmar que los siete avisos eran explotables aquí.

Comparación estructurada del lockfile contra el ZIP: solo cambiaron `next`, `@next/env` y los ocho paquetes de binarios `@next/swc-*`, de 16.4.3 a 16.4.6. No cambió otra dependencia de la aplicación. JSDOM se instaló aparte, únicamente en `deep-audit/test-tools` para pruebas; no fue añadido a package.json de la app.

Archivos de evidencia: `deep-audit/npm-audit.json`, `deep-audit/npm-audit-after.json`.

## Validación ejecutada

**68 pruebas pasaron; 0 fallos, 0 omitidas**, en tres grupos:

1. 50 pruebas existentes de sesión/MFA/logout, almacenamiento Auth, colas/cargas iniciales, realtime, offline, PKCE y ticket de presentación. Log: `deep-audit/client-tests.log`.
2. 14 pruebas React/DOM reales de HomeContent y recuperación de sesión (incluyen 3 nuevas regresiones). Log: `deep-audit/client-dom-tests.log`.
3. 4 nuevas pruebas directas de `readVerifiedAccount`: usuario autenticado diferente, sucursal local ajena, respuesta de facturación con tenant incorrecto y metadatos editables frente a membresía inactiva. Archivo: `tests/client-account-boundary.test.cjs`.

Las 3 nuevas regresiones en `tests/home-startup-retry.test.cjs` prueban:

- cuenta A con lectura pendiente → iniciar cuenta B → llega A tarde: B conserva su negocio y un formulario limpio;
- sucursal B pendiente → seleccionar C → llega B tarde: C permanece y no hereda el borrador anterior;
- lectura autorizada pendiente → cerrar sesión → llega respuesta: ingreso permanece sin contenido privado.

Los transportes y usuarios son sintéticos. Las pruebas ejecutan el código real de componentes/lectores y la suite realtime utiliza PostgreSQL local PGlite para sus fixtures. No se probaron dispositivos físicos iOS/Android ni producción.

Para reproducir DOM: `UNOMESA_JSDOM_MODULE=/workspace/scratch/5d4f033e45ca/deep-audit/test-tools/node_modules/jsdom node --test tests/home-startup-retry.test.cjs tests/session-recovery-dom.test.cjs`.

## Cambios propios

- `package.json`, `package-lock.json`: Next 16.4.6 y sus paquetes correspondientes.
- `tests/home-startup-retry.test.cjs`: amplía el transporte de fixture y añade 3 regresiones cross-account/cross-branch/logout.
- `tests/client-account-boundary.test.cjs`: 4 regresiones de lector de cuenta.
- Ninguna modificación adicional al comportamiento de UI fue necesaria para los casos revisados.

Compilación y suite completa quedan a cargo de la integración final de la auditoría, después de incorporar las correcciones de API/SQL de los otros frentes.
