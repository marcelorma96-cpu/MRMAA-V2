# UnoMesa · Preparar la compra de App Review

Esta entrega permite que cualquier propietario que se registre con Apple en el entorno de pruebas cree su restaurante y pruebe los mismos planes y funciones que en el servicio real. Se usa la pantalla de compra de StoreKit y el servidor verifica la transacción con Apple. No hay que conocer al revisor, registrar el UUID de su restaurante ni concederle acceso permanente.

## 1. Preparar Supabase de pruebas

Crea un proyecto aislado o una rama persistente de Supabase con su propia referencia pública y credenciales. En el panel de Supabase, una rama persistente es una opción si el historial de migraciones está sincronizado. Deja desmarcada **Include data**. Si aplicaste cambios manualmente en el SQL Editor, comprueba que estén en el esquema de pruebas. Mantén esa rama separada y sin fusionarla en producción. Consulta el coste que muestra Supabase antes de aprovisionar. Conserva el proyecto durante la revisión y para pruebas posteriores.

Instala la **estructura actual completa de UnoMesa** usando tus migraciones de base o una exportación de solo esquema desde la base de origen. Incluye funciones, triggers de registro, índices, políticas de acceso y los catálogos de configuración que requiere una instalación limpia. Los SQL numerados del ZIP son actualizaciones históricas y por sí solos no instalan toda la base desde cero. Mantén las cuentas, reservas, clientes, archivos y registros de facturación reales exclusivamente en su proyecto actual.

Antes de crear el primer usuario de prueba, abre **el SQL Editor del proyecto de pruebas**. En una copia de `76_ENTORNO_SANDBOX_APPLE.sql`, reemplaza los dos marcadores por las referencias de proyecto de Supabase de pruebas y de producción. Ejecuta el archivo completo únicamente en el proyecto vacío de pruebas. Este SQL detiene la instalación si ya contiene usuarios o restaurantes y registra la identidad del proyecto. No se requiere SQL nuevo en producción.

Activa en Supabase de pruebas los proveedores de entrada de UnoMesa, incluyendo Apple para `com.unomesa.app`. Configura Site URL y las redirecciones para `https://sandbox.unomesa.com`, los callbacks de la app, el correo de prueba y los buckets/políticas utilizados por UnoMesa. Si ofreces Google, registra también el callback del proyecto de pruebas en Google. Utiliza la guía `ACTIVAR_INGRESO_APPLE.md` para comprobar los ajustes de acceso nativo con Apple.

## 2. Publicar el sitio de pruebas en Vercel

Crea un proyecto Vercel separado usando el contenido de `UNOMESA_FUNCIONAL.zip` y configura **sandbox.unomesa.com** como dominio canónico de ese proyecto. Configura el DNS siguiendo el valor que Vercel indique. Activa HTTPS y comprueba que un revisor pueda llegar al inicio de sesión sin pasar por una pantalla de protección de Vercel.

En el entorno Production **del proyecto Vercel de pruebas**, configura los siguientes valores antes de compilar. Las referencias de proyecto son los identificadores públicos de Supabase de 20 caracteres.

| Variable | Valor en el proyecto de pruebas |
| --- | --- |
| APPLE_SANDBOX_DEPLOYMENT | true |
| APPLE_SANDBOX_PROJECT_REF | Referencia del proyecto de pruebas |
| APPLE_PRODUCTION_PROJECT_REF | Referencia del proyecto real |
| NEXT_PUBLIC_SITE_URL | https://sandbox.unomesa.com |
| NEXT_PUBLIC_SUPABASE_URL | https://<referencia-de-pruebas>.supabase.co |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | Clave pública del proyecto de pruebas |
| SUPABASE_SECRET_KEY o SUPABASE_SERVICE_ROLE_KEY | Clave del servidor del proyecto de pruebas |
| APPLE_BILLING_ENABLED | true |
| APPLE_BILLING_MODE | test |
| NEXT_PUBLIC_APPLE_AUTH_ENABLED | true |
| GOOGLE_PLAY_BILLING_ENABLED | false |

Configura las credenciales de App Store Server API para el bundle de UnoMesa (`APPLE_ISSUER_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`) y las de Continuar con Apple (`APPLE_LOGIN_TEAM_ID`, `APPLE_LOGIN_KEY_ID`, `APPLE_LOGIN_PRIVATE_KEY`). Usa una clave independiente de cifrado de 32 bytes en Base64 para `APPLE_LOGIN_GRANT_KEY` y un `CRON_SECRET` propio de pruebas. Las claves privadas se configuran en Vercel. Las compras de prueba de este proyecto no requieren listas de restaurantes. Deja fuera las credenciales comerciales de Lemon Squeezy y Google Play y usa servicios de prueba para integraciones externas.

En **App Store Connect → UnoMesa → App Information → App Store Server Notifications**, configura la **Sandbox Server URL** versión 2 como `https://sandbox.unomesa.com/api/billing/apple`. Conserva la URL real en **Production Server URL**. La URL sandbox es compartida por los testers de este mismo bundle. Comprueba en Vercel que las notificaciones y la tarea de conciliación llegan al dominio canónico de pruebas. Si el programador utiliza un alias de Vercel, usa el dominio canónico para invocar la ruta de conciliación con el secreto propio de pruebas.

## 3. Publicar la web principal y preparar TestFlight

Despliega el mismo ZIP web en el proyecto principal `mrmaa-v2` con sus variables actuales. En el proyecto principal deja `APPLE_SANDBOX_DEPLOYMENT` sin definir. Para la revisión inicial conserva `APPLE_BILLING_MODE=test` y `APPLE_BILLING_ENABLED=true` como en tu captura. La ruta pública `https://www.unomesa.com/api/billing/apple-environment` debe contestar con `{"mode":"test"}`. Visita `https://sandbox.unomesa.com/mobile` y comprueba que abre el inicio de sesión de UnoMesa.

Abre el proyecto de `UNOMESA_iOS.zip` en Xcode. En el target de UnoMesa configura el ajuste de compilación `UNOMESA_SANDBOX_SUPABASE_HOST` con el hostname exacto del Supabase de pruebas para el acceso con Google, sin protocolo ni rutas. Conserva el bundle ID y el equipo de firma. Archiva y sube **build 34** a TestFlight, o usa un número de build libre superior si 34 ya existe en tu cuenta. El build 33 seguía abriendo un único sitio. Publicar solo el ZIP web no actualiza ese binario.

## 4. Prueba que decide el reenvío

1. Instala por TestFlight el build candidato en un iPad. Usa una identidad Apple que aún no se haya registrado en este proyecto de pruebas. Pulsa **Continuar con Apple** y completa el alta de un restaurante. Comprueba que la cuenta nace en prueba gratuita en el proyecto de pruebas.
2. Entra en **Más → Configuración → Suscripción**. Si se muestra **Opciones de configuración**, ábrelo y elige **Suscripción**. Selecciona Basic mensual y toca **Subscribe**. Cancela la hoja de Apple una vez y comprueba que sigue la prueba gratuita. Toca de nuevo y confirma. Tras la respuesta verificada debe aparecer Basic activo. Vuelve a abrir la app y confirma que mantiene Basic.
3. Cambia de plan y comprueba el producto vigente y los cambios pendientes según la respuesta de Apple. Usa **Gestionar suscripción** para desactivar la renovación y comprueba que conserva el período pagado. Prueba **Restaurar compras** con la misma cuenta.
4. Repite el alta con **un segundo propietario nuevo** y un historial sandbox independiente para la segunda compra. La prueba debe funcionar sin editar Vercel, añadir IDs ni tocar las cuentas Advanced de producción. Conserva el número de build y la hora de las pruebas.
5. Comprueba en App Store Connect que el Paid Apps Agreement está activo y que las suscripciones enviadas tienen completos sus precios y la información de revisión. Selecciona el build efectivamente probado. Explica en las notas que el revisor puede crear su restaurante con Apple y probar una suscripción desde **More → Settings → Subscription**. Si aparece el selector de secciones en pantalla compacta, se llama **Settings sections**. Reenvía una vez completadas estas comprobaciones.

Para la primera publicación, usa lanzamiento manual si necesitas coordinar el cambio. Antes de liberar la app a clientes reales, configura el proyecto principal para compras reales de Apple (`APPLE_BILLING_MODE=live`, credenciales válidas y `APPLE_APP_ID` numérico correcto), vuelve a desplegar y verifica la respuesta pública `{"mode":"live"}`. El proyecto separado de pruebas conserva `test`. Así una instalación de la App Store puede usar el restaurante real y TestFlight puede seguir probando en su entorno.

En revisiones posteriores, cuando ya haya clientes de iOS en producción, mantén el proyecto principal en `live`. Para dirigir un build pendiente de publicación al proyecto de pruebas, configura temporalmente `APPLE_REVIEW_BUILD` en Vercel principal con el número de ese build y vuelve a desplegar. Verifica que `/api/billing/apple-environment?build=N` devuelva `test` para el build nuevo y `live` para el build ya publicado. Cualquier restaurante que cree el revisor en el build nuevo utiliza el mismo entorno de prueba. Retira el número y verifica el resultado `live` antes de liberar ese build a los clientes. Las transacciones siguen requiriendo verificación de Apple en su entorno. Usa en las notas de revisión una descripción transparente de estas pruebas de compra.

## Notas para App Review

Después de confirmar personalmente la prueba en el build que vas a enviar, puedes incluir este texto en las notas.

> You can use Sign in with Apple to create a new UnoMesa account and restaurant. Any newly created restaurant can test subscriptions. Open More → Settings → Subscription. If the section list is collapsed, tap Settings sections, then Subscription. Choose Basic Monthly and tap Subscribe to open the Apple purchase sheet. Test purchases are verified with Apple in the sandbox and apply only to the test restaurant. You can also manage the subscription or restore purchases from the same screen.

## Referencias

[Revisión de compras en sandbox de Apple](https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases/) · [Notificaciones de suscripciones](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications/) · [Ramas de Supabase](https://supabase.com/docs/guides/deployment/branching)
