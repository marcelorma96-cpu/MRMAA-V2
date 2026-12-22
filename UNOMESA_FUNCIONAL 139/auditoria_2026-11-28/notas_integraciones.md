# Auditoría de integraciones y recursos públicos — UnoMesa

Fecha: 2026-11-28. Fuente revisada: `deep-audit/current/UNOMESA_FUNCIONAL`.

## Resultado y alcance

No se confirmó una vulnerabilidad de cruce entre negocios en las rutas de este alcance: página pública, solicitudes del buzón público, subida y eliminación de recursos públicos, proxy de logotipo, limpieza de archivos por negocio, correo de seguridad/soporte y conciliación de suscripciones Apple, Google y Lemon Squeezy. Esto no certifica por sí solo la configuración de producción: la evidencia de las políticas instaladas disponible es una captura histórica del 29 de octubre; hace falta contrastar el catálogo actual de producción mediante una consulta de solo lectura.

La revisión fue de código y pruebas locales con datos ficticios. No se hicieron peticiones a producción ni a proveedores de pago, no se enviaron correos/mensajes y no se modificaron datos reales. No cambié archivos de ejecución. Añadí exclusivamente `tests/public-tenant-boundary.test.cjs`.

## Aislamiento observado

| Superficie | Control comprobado | Evidencia principal |
| --- | --- | --- |
| Operaciones de suscripción | Token validado con `getUser`, MFA, membresía activa y propietario administrador; al facturar una sucursal se resuelve y vuelve a comprobar la cuenta raíz | `lib/billing-server.ts`, `billingContext` |
| Compras Apple/Google | La identidad del negocio viene del token de cuenta verificado por el proveedor, y debe coincidir con el registro interno; se comparan proveedor y entorno; conciliación serializada por negocio | `lib/store-billing-server.ts`, `reconcileStore` |
| Notificación Apple | Verificación de JWS y certificados, paquete y entorno; se vuelve a consultar/verificar la compra antes de aplicar derechos | `lib/store-verification.ts`, `lib/store-billing-server.ts` |
| Notificación Google | JWT de Google con audiencia, emisor, correo verificado y cuenta de servicio configurada; paquete fijo; consulta de compra a API del proveedor | `lib/store-verification.ts`, `lib/store-billing-server.ts` |
| Lemon Squeezy | HMAC del cuerpo original; tienda/modo correctos; se resuelve el intento de checkout persistido y se comparan los identificadores; nueva consulta al proveedor antes de otorgar capacidad | `lib/lemon-squeezy.ts`, `lib/billing-lemon-provider.ts` |
| Publicación y archivos | Autenticación/MFA y RPC autorizada antes de obtener el cliente privilegiado; archivo reservado por RPC con ruta del negocio y UUID; una página no puede referenciar un archivo de otro negocio | `lib/public-server.ts`, `app/api/public-assets/route.ts`, `50_PAGINA_PUBLICA.sql` |
| Buzón y cotización de solicitudes públicas | RPCs con autorización y filtros `restaurant_id`; no hay acceso directo de `anon`/`authenticated` a sus tablas; conversión verifica solicitud y cotización del mismo negocio | `50_PAGINA_PUBLICA.sql` |
| Proxy de logotipo | El slug publicado resuelve el negocio; origen de Supabase fijo, bucket/ruta de ese negocio, sin redirecciones, tamaño acotado y comprobación del tipo real | `lib/public-logo.ts`, `app/r/[slug]/logo/route.ts` |
| Limpieza de almacenamiento | UUID de negocio estricto y prefijo fijo; rechaza nombres con separadores, `.` o `..` antes de eliminar | `lib/tenant-storage-cleanup.ts` |
| Correo de seguridad y soporte | Destinatarios derivados del usuario verificado, propietario del negocio o soporte configurado; permisos/membresía del negocio antes de consultas privilegiadas; SMTP sin carga de archivos/URLs | `app/api/security/email/route.ts` |

Los enlaces WhatsApp revisados abren el canal elegido; no encontré un proxy de servidor que permita extraer documentos privados por una URL arbitraria. Los PDF privados de cotización/reserva revisados se generan en el cliente. Esta observación no equivale a una inspección de archivos históricos ya subidos a producción.

## Archivos públicos: comportamiento intencional

`unomesa-public` es un bucket público por diseño. Contiene imágenes y PDF seleccionados para la página comercial. La interfaz advierte que estos archivos son públicos y que no deben cargarse documentos privados (`components/public-page-settings.tsx`). Una URL conocida de un archivo de ese bucket es pública aunque la página deje de publicarse; publicar/despublicar la página no transforma el bucket en privado. No clasificar ese comportamiento como filtración de reservas/clientes internos, pero sí mantener esta distinción operativa.

La captura histórica `deep-audit/historical/production_snapshot_2026-10-29.json` contiene cuatro políticas de `mrmaa-branding` para usuarios autenticados (SELECT/INSERT/UPDATE/DELETE), todas vinculadas a `v2_current_admin` del primer UUID de la ruta; UPDATE comprueba tanto USING como WITH CHECK. También contiene la política restrictiva de MFA aplicable a ese bucket. Esto respalda el diseño de aislamiento de escritura, pero no demuestra la configuración instalada hoy ni vuelve privado un bucket configurado como público.

## Verificación local

Resultado: **70 pruebas aprobadas, 0 fallos**, ejecutadas en dos grupos:

1. 68 pruebas existentes: `store-reconciliation`, `store-verification`, `store-billing-sql`, `billing-reconciliation`, `public-restaurant`, `public-logo`, `public-turnstile`, `branch-trash-worker`. Registro: `deep-audit/integrations-tests.log`.
2. 2 pruebas nuevas: `tests/public-tenant-boundary.test.cjs`. Registro: `deep-audit/public-boundary-tests.log`.

Las pruebas nuevas instalan el SQL real de la página pública en PGlite con dos negocios ficticios y dependencias base de autenticación/membresía modeladas por el fixture existente. Con usuario A y registros B existentes comprueban: denegación de configuración/buzón de B, rechazo de IDs B al separar archivos/actualizar solicitudes/convertir cotizaciones, rechazo de publicación de archivos B, denegación de lectura directa de solicitudes y persistencia sin cambios del registro B. El usuario anónimo únicamente obtiene el contenido deliberadamente publicado. La otra prueba intenta rutas malformadas y saltos de prefijo en la limpieza de archivos, sin que llegue a ejecutarse ninguna eliminación.

Estos tests validan el contrato de los módulos y las comprobaciones SQL que incluyen, no una sesión real contra Supabase ni las funciones de autenticación/membresía del sistema completo. Las pruebas existentes de pagos utilizan dobles del proveedor; la firma/configuración real de producción debe verificarse por su configuración y registros autorizados, sin iniciar cobros.

## Límites y escala en este alcance

Los siguientes son topes de producto explícitos, no límites de registros globales de PostgreSQL:

- Recursos públicos: 3 MiB por archivo; máximo 30 archivos y 20 MiB acumulados por negocio; reserva con bloqueo transaccional por negocio.
- Documento de página pública: máximo 150000 bytes; 60 menús, 60 áreas, 5 PDFs y 3 canales de contacto.
- Buzón: consulta de 26 filas para mostrar 25 y detectar siguiente página; paginación por cursor `(created_at,id)` e índices que comienzan por `restaurant_id`, con variante por estado.
- Conciliación de pagos: candado por negocio, no un candado único global que serialice todos los negocios.
- Limpieza de archivos: lotes acotados y plazo máximo de trabajo por ejecución.

Nada en estos módulos establece un techo global de miles de negocios. No se puede convertir esta constatación en una promesa de millones de registros con tiempos de respuesta específicos sin medir distribución real, consultas dominantes, recursos contratados, conexiones y carga concurrente. El análisis general de índices/RLS/capacidad se consolida por separado.

## Pendiente necesario para cerrar la auditoría de producción

Contrastar una captura actual de solo lectura de RLS/ACL, definiciones de funciones y configuración de buckets con los archivos revisados. Confirmar que los recursos ubicados en buckets públicos son material deliberadamente público. Revisar por metadatos/configuración autorizada que secretos, modo de tienda, cuenta de servicio y URLs de notificación correspondan al despliegue, sin copiar secretos al informe. No hace falta borrar datos para estas comprobaciones.
