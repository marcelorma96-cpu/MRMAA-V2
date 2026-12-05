# Revisión de compras · iOS 42

Las instrucciones vigentes están al inicio de **00_LEER_PRIMERO_UNOMESA.md**. En un restaurante nuevo, el propietario puede iniciar la compra desde iOS. El proveedor comercial determina dónde se gestiona la suscripción. Para probar la primera compra y el cambio de plan, utiliza el build 42 de TestFlight junto con SQL 87 y Vercel 90.

## Historial

## 2 de diciembre de 2026 · Comprar con Apple al vencer un plan web

Publica este proyecto en el mismo proyecto de Vercel y conserva `APPLE_BILLING_ENABLED=true` y `APPLE_BILLING_MODE=live`. Esta actualización usa las migraciones de suscripciones 76 a 82 de la entrega anterior. Si ya están instaladas, puedes continuar con el despliegue web. El cambio en StoreKit se distribuye con el proyecto iOS 1.0, build 37. Abre `UnoMesa.xcodeproj` de ese ZIP, firma con el equipo habitual, archívalo, súbelo a App Store Connect y actualiza UnoMesa desde TestFlight. Para esta corrección puedes conservar la versión Android que ya usas.

Para probar el caso del video, entra con la misma cuenta de UnoMesa que tenía el pago web vencido y elige un plan en **Suscripción**. Si el grupo de suscripción de Apple está disponible, debe abrirse la hoja de compra del sistema. Al confirmar en TestFlight, comprueba que el plan elegido aparezca como prueba de Apple. Si Apple tiene una suscripción vigente en ese grupo vinculada a otro restaurante, la app muestra cómo resolver esa situación. La grabación del build 35 por sí sola no permite identificar el titular de la compra.

# UnoMesa · Publicar con cobros reales

Para instalar esta entrega sobre una cuenta existente, sigue la sección **Recuperar o cambiar una suscripción de UnoMesa** en **00_LEER_PRIMERO_UNOMESA.md**. El archivo acumulativo **Actualizar_Suscripciones_UnoMesa.sql** incluye la preparación de facturación descrita abajo.


La app pública y TestFlight abren **www.unomesa.com**. Usa los proyectos de Vercel y Supabase que ya tienes. El servidor verifica con Apple dónde ocurrió cada transacción. La configuración de Vercel se queda en **live** durante la revisión y después de publicar.

| Dónde se instala o revisa la app | Qué ocurre al confirmar una compra |
| --- | --- |
| App Store pública | Apple procesa una suscripción real con las condiciones que muestra su hoja de compra. UnoMesa activa el plan comercial al verificar la transacción. |
| TestFlight | Apple procesa una compra de prueba. El propietario puede probar la compra y consultar su estado en la app. |
| App Review | Apple revisa en su sandbox y puede crear un restaurante nuevo desde la app enviada. No tienes que invitar al revisor a TestFlight, conocer su correo ni registrar un restaurante por adelantado. |

**Crear una cuenta o un restaurante no cobra nada.** La prueba gratuita de UnoMesa es independiente de la tienda. Si la misma persona pasa de TestFlight a la versión pública, conserva su cuenta y datos. Para iniciar un cobro público, debe confirmar una compra real en la App Store. Una compra de TestFlight tampoco cancela una suscripción real.

## 1. Instalar el SQL en el proyecto de UnoMesa

En el SQL Editor del **Supabase actual** abre una consulta nueva, pega únicamente el contenido completo de **76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql** y ejecútalo. Con los SQL previos de pagos y multisucursal ya instalados, este es el único SQL nuevo. Puedes descargarlo por separado o encontrarlo en el ZIP web.

Esta instalación incorpora funciones e información separada para las suscripciones de prueba. No requiere borrar datos, reiniciar pruebas gratuitas, modificar las dos cuentas Advanced sin vencimiento ni registrar UUID. El archivo anterior **76_ENTORNO_SANDBOX_APPLE.sql** correspondía al diseño de dos proyectos y se deja de usar. Si ya lo aplicaste en un proyecto separado, esta entrega no requiere borrarlo ni unirlo al proyecto real.

## 2. Configurar Vercel y desplegar el ZIP web

En **mrmaa-v2 → Settings → Environment Variables → Production** deja estos valores. Comprueba las credenciales privadas directamente en Vercel.

| Variable | Valor para producción |
| --- | --- |
| APPLE_BILLING_ENABLED | true |
| APPLE_BILLING_MODE | live |
| APPLE_APP_ID | ID numérico de UnoMesa en App Store Connect |
| APPLE_ISSUER_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY | Credenciales de In-App Purchase del mismo equipo de Apple |
| NEXT_PUBLIC_APPLE_AUTH_ENABLED | true, con Continuar con Apple ya configurado |

**Sustituye el valor `test` visible en tu captura por `live` al desplegar este ZIP.** Sube el código nuevo antes de crear el despliegue de Production. Un redeploy de un código anterior repetiría su lógica anterior. Conserva el dominio, las variables de Supabase, OAuth, Apple Login y las demás integraciones actuales. Apple ya no requiere listas de restaurantes. Las listas que uses para desarrollo en Google Play tienen otra finalidad.

Si también vas a cobrar en la app pública de Android, comprueba **GOOGLE_PLAY_BILLING_ENABLED=true** y **GOOGLE_PLAY_BILLING_MODE=live**, la cuenta de servicio en **GOOGLE_PLAY_SERVICE_ACCOUNT_JSON**, la audiencia **GOOGLE_PLAY_PUSH_AUDIENCE** y la cuenta de Pub/Sub **GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT**. En Play Console verifica que los planes base estén activos en los países donde vendes y que se entreguen las notificaciones al servidor. El servidor de Google en modo live exige una compra real. Esta actualización de Apple no requiere subir un nuevo binario Android ni cambiar el proveedor web.

## 3. Configurar Apple y subir el build 35

En App Store Connect comprueba el **Paid Apps Agreement** activo, los datos fiscales y bancarios y que las suscripciones a ofrecer estén asociadas a la versión con los precios, territorios e información de revisión completos. Mantén los distintos niveles en el grupo de suscripciones de UnoMesa para que Apple gestione los cambios de plan. La app presenta el precio que devuelve StoreKit.

En **App Information → App Store Server Notifications** configura **Version 2** con esta misma URL para **Production Server URL** y **Sandbox Server URL**:

`https://www.unomesa.com/api/billing/apple`

Abre el proyecto de **UNOMESA_iOS.zip** en Xcode, conserva el equipo de firma y el bundle **com.unomesa.app**, archiva el **build 35** y súbelo a App Store Connect. Si ese número ya está ocupado, usa el siguiente número libre. El build 34 anterior apuntaba a un sitio de pruebas separado. El nuevo proyecto utiliza el sitio habitual.

## 4. Comprobar el recorrido en el iPad y enviar

1. Instala el build candidato desde TestFlight. Entra con Apple como un propietario nuevo, completa el alta y abre **More → Settings → Subscription**. Si las secciones están contraídas, pulsa **Settings sections**.
2. Elige **Basic Monthly** y pulsa **Subscribe**. Debe aparecer la hoja nativa de Apple. Cancélala una vez y confirma que no se creó la suscripción. Repite y acepta. Comprueba que aparece Basic y que persiste al cerrar y abrir la app.
3. Cambia a Advanced y luego a un plan inferior. Revisa el plan vigente y el cambio previsto según el calendario que indique Apple. En **Manage subscription** desactiva la renovación y comprueba el vencimiento. En **Restore purchases** recupera la compra con el mismo restaurante y la misma cuenta de la tienda.
4. Registra un segundo propietario nuevo. Para realizar una segunda compra independiente usa también otra cuenta de tienda de pruebas o un historial de compras de prueba limpio. Ningún paso requiere editar Vercel entre cuentas.
5. Selecciona para revisión el mismo build probado. Después de la aprobación, déjalo disponible al público mediante la opción de publicación elegida en App Store Connect. Mantén `APPLE_BILLING_MODE=live`. La primera venta real podrá confirmarse en App Store Connect y en el plan del restaurante.

### Qué representa una compra de prueba dentro de UnoMesa

El panel de iOS puede mostrar la compra, el cambio de plan, la renovación o la cancelación que Apple verificó en sandbox. Mientras el restaurante nuevo disfruta de sus 10 días de prueba gratuita, puede probar los módulos habilitados y la interfaz del plan seleccionado. Una transacción simulada no extiende el acceso comercial después del vencimiento, no añade sucursales de pago en los datos reales y no sobreescribe una suscripción de producción. Las compras reales verificadas sí actualizan el plan y la capacidad contratados. Si una versión anterior había mostrado como pagado un recibo de prueba, la nueva versión consulta las fechas originales de prueba del restaurante y conserva el historial. Un pago real posterior se puede confirmar con la misma cuenta.

### Nota en inglés para App Review

Puedes incluir esta nota después de comprobar el recorrido en el dispositivo.

> You can create a new UnoMesa account and restaurant using Sign in with Apple. Open More → Settings → Subscription. If the settings sections are collapsed, tap Settings sections, then Subscription. Choose Basic Monthly and tap Subscribe to open the Apple purchase sheet. The submitted build supports App Review sandbox purchases with newly created restaurant accounts. You can manage the subscription or restore purchases from the same screen.

### Referencias oficiales

- [Compras durante App Review](https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases/)
- [Verificación de transacciones en App Store Server API](https://developer.apple.com/documentation/appstoreserverapi)
- [URL de notificaciones de Apple](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications/)
- [Pruebas de Google Play Billing](https://developer.android.com/google/play/billing/test)
