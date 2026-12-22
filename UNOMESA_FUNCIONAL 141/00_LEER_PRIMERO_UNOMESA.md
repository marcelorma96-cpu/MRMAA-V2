# UnoMesa 117 · Solicitudes de eliminación y correo de soporte

## Publicar desde GitHub

Esta entrega web parte de la 116 y mantiene separados Stripe, Apple y Google Play. Sigue usando el contenido web que cargan iOS 47 y Android 20. Estos cambios no requieren recompilar las aplicaciones nativas.

1. En la cuenta de Google Workspace del buzón `support@unomesa.com`, revisá la [contraseña de aplicación](https://myaccount.google.com/apppasswords). Si Google rechaza la actual con el código 535, creá una para UnoMesa si la organización lo permite. La cuenta debe tener verificación en dos pasos. Si la opción no está disponible, revisá la política con el administrador de Workspace. La clave de SMTP es independiente de la contraseña para entrar a UnoMesa.
2. En Vercel, proyecto **mrmaa-v2 → Settings → Environment Variables**, editá únicamente `MRMAA_SMTP_PASSWORD` de **Production**. Guardá la nueva clave de aplicación sin espacios, sin comillas y como secreto. Conservá el resto de variables. Evitá compartir la clave, el código de acceso o capturas que los muestren.
3. La migración `unomesa_117_account_deletion_mail` ya está aplicada en la base de producción de UnoMesa. El archivo en `supabase/migrations` documenta ese cambio para otros entornos. **No ejecutés SQL en producción.** Si preparás otro entorno, instalá la migración en una transacción antes de usar el sitio.
4. Subí a GitHub el contenido de `UNOMESA_FUNCIONAL` en la raíz que ya contiene `package.json`. No reemplacés el repositorio con una carpeta anidada. Conservá cualquier cambio propio posterior a la 116. El despliegue nuevo debe incluir `vercel.json`, ambas rutas de `app/api/account/`, el panel y la configuración de correo. Comprobá el estado **Ready** de Production para el commit correcto. Si editaste la clave después del despliegue, hacé **Redeploy** para que se aplique.
5. Verificá un inicio de sesión nuevo en el panel de soporte. Pedí un código nuevo una vez terminado el contador. Los códigos anteriores pueden haber vencido. Si sigue apareciendo un error, revisá los registros de `/api/security/email` sin compartir datos privados. El control horario sin destinatarios genera `UM-MAIL-SMTP-OK` cuando el servidor acepta las credenciales. Esa verificación por sí sola no prueba que un mensaje llegó al buzón.

## Qué cambia

- La persona autenticada confirma su solicitud en **Configuración → Cuenta** o en **Eliminar cuenta** si su plan venció. La aplicación presenta la referencia después de guardarla. Repetir una solicitud abierta devuelve la misma referencia, sin reiniciar el plazo. El sistema puede limitar reintentos rápidos. Si no aparece referencia, se puede reintentar o contactar a soporte desde la página de eliminación.
- La tabla `v2_account_deletion_requests` no guarda el correo, códigos de ingreso ni credenciales. El servidor obtiene el correo verificado actual para avisar exclusivamente a soporte. La programación de Vercel consulta avisos pendientes cada 5 minutos, protegida por el `CRON_SECRET` existente. Si el envío falla, vuelve a intentarlo al cabo de 5 minutos, 15 minutos, una hora y después cada 6 horas mientras siga pendiente. Un fallo al confirmar la entrega podría generar otro aviso con la misma referencia. Procesá una sola vez cada referencia.
- En el panel de `support@unomesa.com`, **Solicitudes de eliminación de cuenta → Ver solicitudes** muestra las referencias pendientes, el identificador de la cuenta, la fecha y el estado del aviso. La lista es de consulta. No permite entrar a restaurantes ni borra datos. Los permisos de lectura o edición se siguen otorgando en **Configuración → Soporte**, con autorización del restaurante y vencimiento.
- Revisá el panel diariamente aunque no llegue correo. Antes de actuar, verificá identidad y alcance. Confirmá al titular la finalización de la baja. El plazo estimado informado es de 7 días hábiles. Al eliminar la identidad de autenticación, la solicitud se desvincula de ella y sale de la lista. Si el titular retira la solicitud, un operador autorizado puede registrar la fecha en `closed_at` para esa referencia desde Supabase. La aceptación SMTP se guarda en `notified_at` y no equivale a completar el trámite.
- Para una prueba integral usá exclusivamente una cuenta ficticia destinada a esa prueba. Verificá la misma referencia en app, panel y buzón. Nunca procesés una baja de prueba sobre usuarios reales, la cuenta interna o la demo de revisión.

## App Review

Mantené una demo activa de administrador Advanced con datos ficticios y acceso completo durante toda la revisión. La segunda cuenta, con prueba vencida y sin pago pendiente, sirve para abrir la compra de Apple en Sandbox. Las credenciales de soporte quedan reservadas al equipo interno. En las notas del build 47, podés complementar la sección de soporte con el texto siguiente.

> Users can request personal account deletion from Settings → Account or from Delete account on the restricted-access screen. After confirmation, they receive a reference. Authorized support staff review these requests in a separate read-only list. A deletion request never grants access to a restaurant. Restaurant access requires a separate, time-limited authorization by an administrator.

---

## Historial hasta la versión 116

# UnoMesa 116 · Cambiar de plan antes de pagar

## Publicación web

1. Subí a GitHub el contenido de `UNOMESA_FUNCIONAL` en la raíz de **mrmaa-v2**, junto al `package.json` existente. Incluí el archivo nuevo `app/api/billing/checkout/cancel/route.ts` y conservá `lib/stripe-destination.ts` de la 115.
2. Desde la versión 115 no hace falta ejecutar SQL, agregar variables ni cambiar el webhook. No subas los proyectos de iOS o Android al repositorio web.
3. Comprobá que el despliegue de Production en Vercel esté **Ready** para el commit correcto y recargá la web. Las notas históricas de abajo son de versiones anteriores.

## Prueba del botón

- Con la cuenta propietaria y un intento de Stripe sin pagar, abrí **Plan y suscripción**. Podés reabrir el mismo pago o pulsar **Cancelar pago y elegir otro plan**. Revisá la oferta. **Volver** conserva el enlace. **Cerrar enlace y elegir plan** lo invalida en Stripe. Elegí la nueva oferta cuando aparezcan los planes habilitados.
- Si el pago ya se autorizó, pulsá **Actualizar estado** antes de intentar otra compra. Un fallo al consultar Stripe no libera el intento. Si hay otra pestaña con un enlace antiguo, cerrala. La confirmación solo corresponde al intento mostrado y no cancela una suscripción.
- La web usa Stripe para altas elegibles. Los restaurantes vinculados conservan su proveedor, incluso después de cerrar un intento. Un pago incompleto no concede acceso. El plan comercial verificado y sus permisos se consultan en las tres plataformas. El acceso temporal a compras de prueba de Apple tiene alcance de sesión.
- En iOS y Android, volvé a abrir Suscripción en el mismo restaurante. Debe figurar el plan compartido sin un acceso a Stripe ni una segunda compra para una cuenta ya vinculada a otro proveedor. Probá también un restaurante elegible distinto para cada tienda. Usá entornos y cuentas de prueba antes de confirmar compras. Las confirmaciones en producción pueden generar cargos reales.

## Entregas para móviles

El proyecto iOS 47 incluye su propio archivo App_Review_47.txt y las instrucciones de Xcode. Las notas del build 46 incluidas en el historial de este ZIP son anteriores. El proyecto Android 19 es independiente. Si ya hay cambios posteriores en la rama móvil, preservalos. Cada cambio de código nativo requiere su propia compilación y pruebas en dispositivo.

---

## Historial hasta la versión 115

# UnoMesa 115 · Apertura de pagos web con Stripe

Esta entrega contiene el proyecto web completo. Para actualizar desde la versión 114, seguí únicamente los pasos de esta sección. Las notas siguientes corresponden a versiones anteriores.

## Publicación

1. Descomprimí el ZIP y subí el contenido de `UNOMESA_FUNCIONAL` a la raíz del proyecto en GitHub, donde ya está `package.json`. Verificá que se incluya el archivo nuevo `lib/stripe-destination.ts` junto con los archivos actualizados.
2. Conservá las variables de Vercel y el webhook actual. Esta actualización desde la 114 no requiere ejecutar SQL, cambiar precios ni publicar versiones nuevas de iOS o Android.
3. Esperá a que Vercel muestre **Ready** en Production para el nuevo commit de **mrmaa-v2**. Recargá UnoMesa en el navegador.

## Comprobar el pago web

- Si hay un intento abierto, pulsá **Reabrir pago pendiente**. Si el navegador bloquea la pestaña, usá **Abrir pagos seguros**.
- Si el intento venció, pulsá **Actualizar estado** y esperá la confirmación de cierre. Si sigue pendiente, usá **Reabrir pago pendiente** para comprobar su estado. Si ya autorizaste un pago, comprobá su estado antes de volver a pagar.
- Cuando ya no haya un intento abierto y quieras comprar, elegí el plan, la frecuencia y las sucursales correspondientes. Pulsá **Pagar ahora**. Verificá el importe en Stripe. Podés revisar la pantalla sin confirmar un cobro real.

El servidor y el navegador ahora admiten las rutas de Stripe Checkout `/g/pay/` y `/c/pay/` en `checkout.stripe.com` y conservan el enlace completo. Al reabrir un intento cuyo identificador de sesión quedó pendiente de guardar, el servidor busca y verifica la sesión original en Stripe. Abrir el enlace por sí solo no activa una suscripción.

---

## Historial hasta la versión 114

# UnoMesa 114 · Stripe en la web y acceso en iOS

Esta versión reúne el proyecto web completo de la 113, la guía de acceso del build 46 y la selección de Stripe en producción. Incluye los cambios anteriores de reservaciones, duración, fecha y controles del mapa. Las instrucciones de esta sección tienen prioridad sobre los pasos históricos que aparecen más abajo.

## Qué cambia cuando se publique

- En Vercel Production, con `BILLING_PROVIDER` sin definir, las altas web sin proveedor previo pasan a Stripe Checkout con Managed Payments. Se consultan primero los vínculos del restaurante. Un error al consultar el proveedor de origen bloquea la operación. Si falta una credencial de Stripe, el sistema detiene el cobro.
- Los restaurantes vinculados conservan su proveedor, incluso al vencer el plan. Mantené configuradas las credenciales y notificaciones de Lemon Squeezy, Apple y Google Play. No se migran cobros por coincidencia de correo.
- Las compras de las apps siguen en StoreKit y Google Play Billing. En iOS, **Funciones y acceso** explica los planes, el rol, las restricciones, la gestión del pago y el soporte temporal. Está disponible antes de entrar, en Más y en la pantalla de acceso restringido. Es la misma guía para todos los usuarios de iOS.
- Para volver a dirigir las altas sin proveedor a Lemon, definí `BILLING_PROVIDER=lemon_squeezy` en Production y desplegá de nuevo esta versión. Conservá la integración de Stripe para los pagos ya iniciados y suscripciones vigentes.

## Publicar en GitHub y Vercel

1. Descomprimí el ZIP. En el repositorio que publica **mrmaa-v2** integrá el **contenido** de `UNOMESA_FUNCIONAL` en la carpeta donde ya están `package.json`, `app/` y `lib/`. Conservá la estructura, el archivo de bloqueo y cualquier cambio propio más reciente. El parche de acceso de iOS ya está integrado. No subás el proyecto de Xcode en esa carpeta.
2. En la base de UnoMesa se verificaron la tabla de intentos y las tres funciones del SQL 98. Para esta actualización no hay migraciones nuevas. No ejecutes los scripts históricos. El 21 de diciembre se verificaron los nombres de los siete precios y ambos secretos en Production, sin leer sus valores. Confirmá que el destino Live apunte a `https://www.unomesa.com/api/billing/stripe` y esté habilitado. Revisá el estado de la migración de clientes y de Managed Payments en Stripe.
3. Al quedar **Ready** en Production, verificá que el dominio sirva la 114. En la web, con un propietario elegible sin proveedor, comprobá el precio y la cantidad en la pantalla de pago. En producción una confirmación puede generar un cargo real. Cerrá la sesión de pago si solo estás inspeccionando el importe. Usá datos ficticios y un entorno aislado para simular pagos. Los precios de Sandbox y sus secretos son distintos.
4. En el primer pago autorizado revisá las entregas del webhook y la factura pagada, el acceso al restaurante correcto y la ausencia de duplicados. Ante una duda de verificación, conciliá la compra antes de volver a intentar el pago. Consultá [la referencia técnica](STRIPE_WEB_113.md) para los eventos y variables.

## Nuevo envío de iOS

- El ZIP de Vercel publica la interfaz alojada en `/mobile`. El proyecto de iOS se abre por separado en Xcode. Usá el número 46 si está disponible. Si ya fue utilizado, incrementalo y corregí el número en las notas.
- Probá desde TestFlight con dos cuentas normales y datos ficticios. Una cuenta administradora Advanced debe permitir revisar la operación completa durante toda la revisión. La otra debe ser propietaria y elegible para probar StoreKit. Una cuenta vencida con acceso restringido por sí sola no cubre toda la aplicación. Comprobá que el equipo de revisión pueda acceder sin depender de un código que recibás solo vos.
- Revisá los nueve productos de App Store Connect y la selección de las suscripciones que requieran revisión. Verificá compra, restauración y cierre de la hoja de compra. Probá también que el menú de Android conserve Google Play.
- Adaptá [Notas_App_Review_46.txt](Notas_App_Review_46.txt) a las pruebas realizadas. Agregá los accesos solo en los campos privados de App Store Connect. Adjuntá un video breve de las diferencias entre roles, la prueba gratuita, la compra y el soporte autorizado. Conservá estable la interfaz publicada durante la revisión.

## Pruebas de la 114

Compilación local de producción con Node 24 y Next.js 16.4.6, con valores de prueba. Pasaron 158 pruebas automatizadas seleccionadas y dos pruebas adicionales de facturación en Chromium. Se comprobó la guía en español e inglés en la web compilada con el puente de iOS simulado, la ausencia de la guía en web y Android y el rechazo de un POST sin firma. Las comprobaciones usaron datos de prueba y PostgreSQL aislado. No se ejecutaron transacciones reales, una compra en TestFlight ni un despliegue.

## Historial previo a la versión 114

# UnoMesa 113 · Integración de Stripe para suscripciones web

La nueva integración queda inactiva para ventas nuevas mientras se mantenga el proveedor actual. Las suscripciones existentes conservan su origen. Esta entrega incluye los cambios del mapa de la 112.

Antes de publicar, consultá [STRIPE_WEB_113.md](./STRIPE_WEB_113.md). Incluye los nueve eventos, la configuración de los dos secretos, las pruebas y el orden de publicación. La migración nueva es [98_STRIPE_WEB.sql](./98_STRIPE_WEB.sql). El paso a Stripe se activa por separado después de verificar la integración.

## Historial

# UnoMesa 112 · Límite de desplazamiento y acceso a todas las reservaciones

La vista web de reservaciones limita el desplazamiento al final del panel y reduce el margen bajo el plano. El botón **Ver todas las reservaciones** ocupa el ancho disponible justo encima de las mesas. Cuando aparece marcado, el mapa muestra todo el día. Volvé a pulsarlo para recuperar el horario elegido.

## Publicación

Este paquete completo incluye la corrección de fecha de la versión 111. Podés pasar directamente de la 110 a la 112. Conservá la configuración de Vercel y cualquier cambio propio posterior. Esta entrega no requiere SQL, cambios de datos ni una nueva compilación de las apps nativas.

Si ya publicaste la versión 111, los archivos modificados de la aplicación son `components/floor-plan.tsx`, `app/globals.css` y `app/floor-responsive.css`. La prueba adicional está en `tests/floor-offline-read.test.cjs`.

## Comprobación en el navegador

1. En Reservaciones → Mapa completo elegí una fecha, hora y duración. Activá y desactivá **Ver todas las reservaciones** sobre el plano. Al volver al horario, comprobá los valores elegidos.
2. Desplazate hasta el final de la página con el menú lateral visible y luego oculto. Comprobá que el contenido termine tras el panel más alto, sin la franja negra. Probá el zoom, el movimiento del plano y el desplazamiento dentro de la agenda.
3. Repetí la comprobación en Mesas por área. Al regresar a Listado, el desplazamiento vuelve a su comportamiento habitual.

## Entregas anteriores

# UnoMesa 111 · Fecha del mapa de reservaciones

El selector muestra el día elegido al pulsar las flechas o usar el calendario. Durante la carga de otro día, la agenda indica la fecha solicitada y espera las reservaciones de ese día. Para reservar una mesa o un área, se espera a que se confirme la disponibilidad correspondiente.

## Publicación

Esta entrega web parte del paquete 110. Conservá la configuración de Vercel. Si tu rama tiene cambios posteriores, integrá las diferencias de esta entrega sin sobrescribirlos. Los cambios de la app están en `components/date-navigator.tsx`, `components/date-navigator.module.css`, `components/floor-plan.tsx` y `components/restaurant-overview.tsx`. Las pruebas están en `tests/date-navigator.test.cjs` y `tests/floor-area-visibility.test.cjs`.

Publicá la versión web con tu proceso habitual. Esta corrección no requiere ejecutar SQL, modificar datos, cambiar la configuración de cobros ni generar otra versión de las apps móviles.

## Comprobación después del despliegue

1. En Reservaciones → Mapa completo, elegí el miércoles 16 de diciembre de 2026 y pulsá dos veces la flecha derecha. El selector debe mostrar el viernes 18 y la agenda debe indicar 2026-12-18.
2. Volvé al 16 y elegí el 18 desde el calendario. Compará la agenda y los totales con el listado del mismo día y los mismos filtros.
3. Elegí una mesa disponible y abrí el formulario de reservación. Verificá el día 18 y cerrá el formulario sin guardar. Probá también el botón Hoy.

## Entregas anteriores

# UnoMesa 110 · Consulta de suscripciones en iOS

Esta actualización web parte del ZIP 109. Conservá la configuración de Vercel. El cambio no requiere SQL ni modificar el proyecto nativo del build 45. Si ya tenés otros cambios en tu rama, integrá únicamente las diferencias en `lib/apple-store-session.ts`, `lib/store-billing-message.ts`, `components/store-billing-panel.tsx`, sus dos pruebas y las notas. Probá en una vista previa antes de publicar en el sitio que carga la app.

Al abrir Suscripción, si Apple no encuentra la transacción y StoreKit la había marcado como finalizada, UnoMesa vuelve a consultar el dispositivo una vez. Si recibe otro identificador, lo verifica en el servidor. Si Apple sigue sin poder confirmar el estado, el aviso conserva UM-AP-LOOKUP y ofrece **Reintentar**. Ese botón consulta el estado sin iniciar una compra. La app conserva el flujo de verificación de las compras pendientes. No se concede acceso por el solo hecho de que exista una transacción en el dispositivo.

## Comprobación en TestFlight antes del envío

1. Entrá como propietario en una cuenta de demostración apta para comprar. Abrí Configuración → Suscripción sin tocar ningún plan. Verificá que aparezcan el estado correcto y los planes, sin errores persistentes. Repetí la comprobación al volver del segundo plano.
2. Usá una cuenta de prueba para confirmar una sola compra en Sandbox. Comprobá que aparezcan el plan y el período correctos, que el acceso funcione y que se mantenga al volver a abrir la app. Si ya confirmaste una compra, usá **Verificar compra** si aparece. Evitá iniciar otro pago.
3. Probá el cambio de plan y la expiración en Sandbox. Si persiste **UM-AP-LOOKUP**, si aparece **UM-AP-SESSION-RECEIPT** sin recuperar acceso o si el plan queda desactualizado, detené el envío. Guardá hora, versión de la app y paso que falló, sin incluir contraseñas ni comprobantes.
4. Volvé a comprobar las cuentas de revisión y usá las notas actualizadas de este paquete. No des por vencida una suscripción solo por la hora del último período registrado. Apple puede renovarla en Sandbox.

## Historial de entregas

# UnoMesa 109 · Suscripciones en iOS y acceso de soporte

Esta entrega parte del paquete web 108 e incluye sus cambios de reservas. Publicá el código web que sirve www.unomesa.com/mobile y usá el proyecto iOS 1.0 (45) para el nuevo envío. Las instrucciones y notas para Apple están en Notas_App_Review_45.txt. No se requiere una migración SQL desde 108.

# UnoMesa 107 · Suscripciones y avisos

Lea **00_FACTURACION_UNOMESA_107.md**. El cambio desde 106 no requiere SQL ni un nuevo build móvil. Falta conectar los avisos de Google Play y confirmar el correo después de publicar. Las notas anteriores se conservan a continuación.

# UnoMesa 106 · Verificación de Apple

Lea **00_VERIFICACION_APPLE_106.md**. No requiere SQL adicional desde la 105 ni otro build si usa iOS 44. Las notas anteriores se conservan a continuación.

# UnoMesa 105 · Candidato para revisión con iOS 44

Lea **00_REVISION_APPLE_44.txt** antes de publicar. La actualización desde 104 no requiere SQL. Pruebe la compilación con las dependencias fijadas y valide el flujo de eliminación de cuenta. Las instrucciones siguientes se conservan como historial de las versiones anteriores.

# UnoMesa 104 · Usuarios y accesos

## Instalación desde la versión 103

Si ya ejecutó el SQL 97, basta con publicar el contenido de **UNOMESA_FUNCIONAL** del ZIP 104 en Vercel. Conserve las variables existentes. Recargue la web y vuelva a abrir la aplicación en los teléfonos.

El administrador encontrará **Configurar PIN** en **Configuración → Usuarios y accesos**, antes de los permisos de exportación. Se conservan los PIN y permisos actuales. Las sesiones, los respaldos, la papelera y el historial siguen en **Seguridad**.

## Si actualiza desde la versión 102

1. Si ya instaló el SQL 96, ejecute únicamente **97_PIN_POR_SECCION_Y_AREA.sql** completo en el editor SQL de Supabase. Si se quedó en el 95, ejecute primero **96_PIN_FORMULARIO_INVITADOS_HORA.sql**. Espere la confirmación de cada script antes de seguir.
2. Publique el contenido de **UNOMESA_FUNCIONAL** del ZIP 104 en el proyecto habitual de Vercel. Conserve las variables existentes. Recargue la web y cierre y abra de nuevo la aplicación en los teléfonos.
3. Como administrador, abra **Configuración → Usuarios y accesos → Configurar PIN → Cuándo pedir el PIN**. Revise las opciones en cada restaurante. Los cambios en los interruptores se guardan automáticamente. La protección general requiere al menos un PIN de administrador.

## Configuración por campo

- Deje apagado **Pedir PIN al tocar Editar** para elegir por separado cliente o nombre, fecha, hora, invitados, área y anticipo o forma de pago. El PIN se pide al guardar cambios en campos protegidos de una reserva o cotización existente.
- **Área** comienza apagada en el modo por campo. Enciéndala y use **Editar permisos → Cambiar área → Guardar permisos** para cada persona que pueda autorizarla. Incluye cambios en una o varias áreas. Si falta asignar a alguien para un campo, verá un aviso.
- Al apagar un campo, desaparece de **Agregar persona** y **Editar permisos**. Los permisos ya concedidos para ese campo se conservan y se recuperan al reactivarlo. Las personas nuevas no reciben permisos ocultos.
- Si cambia varios campos, un mismo PIN debe cubrir todos los cambios protegidos. Si Fecha está apagada y Área encendida, cambiar solo la fecha no requiere PIN. Cambiar ambas pide únicamente el permiso de Área.
- **Pedir PIN al tocar Editar** protege el formulario completo antes de abrirlo. Si nadie tiene ese permiso, elija la primera persona y confirme. Al volver al modo por campos, se recupera la selección anterior.
- Puede escoger por separado cuándo pedir PIN al eliminar una reserva con anticipo o sin él. Se mantiene el registro del nombre y motivo. Con la protección general activa, las eliminaciones en grupo o definitivas siempre requieren un PIN de administrador.

## Comprobación recomendada

Pruebe con un registro de ejemplo. Desactive Fecha, active Área y compruebe la lista de permisos de un gerente. Guarde un cambio solo de fecha y luego otro de área. Cancele la solicitud de PIN y confirme que el cambio de área no se guardó. Repita con un PIN autorizado y revise el historial. Si la reserva tiene una cotización vinculada, revise ambos registros.

La actualización conserva los PIN existentes. No modifica suscripciones, credenciales de tienda ni proyectos nativos.

---

## Referencia histórica · No repetir las instalaciones anteriores

# UnoMesa 102 · Configuración móvil y permisos de edición

1. Si ya instaló el SQL 95, ejecute una vez el archivo completo **96_PIN_FORMULARIO_INVITADOS_HORA.sql** en el editor SQL del proyecto de Supabase correspondiente. Si aparece un error, guarde el mensaje y revise el requisito antes de publicar.
2. Publique el contenido del directorio **UNOMESA_FUNCIONAL** en el proyecto habitual de Vercel. Mantenga las variables existentes. Actualice la web y cierre y abra de nuevo la app para cargar los cambios.
3. En **Configuración → Usuarios y accesos → Configurar PIN**, use **Agregar persona** o **Editar permisos**. Los PIN y permisos anteriores se conservan. Si la protección ya está activa, asigne los permisos nuevos de hora e invitados al instalar esta versión. Una sola persona debe poder autorizar todos los campos que se cambien a la vez.
4. Para pedir el PIN antes de abrir una reserva o cotización guardada, marque **Editar todo el formulario** en al menos una persona, guarde y active **Pedir PIN al tocar Editar** para el restaurante. Con la protección general encendida y esta opción apagada, el PIN se pide al guardar los cambios de cliente o nombre, fecha, hora, invitados, anticipo o forma de pago. Las eliminaciones mantienen sus propios permisos.
5. Pruebe en una reserva de ejemplo. Cancele la solicitud de PIN y confirme que el editor se mantiene cerrado. Vuelva a abrir con un PIN autorizado, cambie invitados y hora, guarde y revise el historial. La autorización vale para una edición durante 30 minutos. Las reservas y cotizaciones nuevas sin vínculo se crean sin pedir PIN.

## Documentación de versiones anteriores

Los pasos que siguen son históricos. Para actualizar desde la versión 101 solo se necesitan los pasos anteriores.

# Flujo original de suscripciones · Vercel 90 e iOS 42

El propietario puede elegir un proveedor para su primera suscripción. A partir de entonces, consulta, renueva, cancela o cambia el plan con el proveedor correspondiente. El plan vigente habilita el restaurante en iOS, Android y web según los permisos de su equipo.

1. Si ya instalaste SQL 86, ejecuta la migración **87_REINTENTAR_COMPRAS_APPLE.sql** antes de publicar. La instalación conserva los registros existentes.
2. Publica **UnoMesa_Vercel_Flujo_Original_90.zip** en el Vercel habitual. Conserva las variables de facturación en `live` y prueba desde el build 42 de TestFlight.

Si ya confirmaste en Apple y falta recuperar el acceso, abre el mismo restaurante y usa **Restaurar compras**. Cuando Apple confirma un pago vigente para ese restaurante, se abre el plan correspondiente. Una pantalla de pago que quedó abierta sin respuesta tiene un plazo de 15 minutos. Si Apple confirma que la compra espera aprobación, UnoMesa conserva ese estado hasta que Apple la resuelva.

## Historial de versiones

# Verificación de compras en iPhone · Vercel 89 e iOS 42

Si ya instalaste SQL 86 y usas el build 42 en TestFlight, publica **UnoMesa_Vercel_Verificacion_89.zip** en el proyecto habitual de Vercel. Esta entrega actualiza la pantalla de suscripciones y la verificación de los comprobantes que devuelve Apple. Conserva las variables comerciales de Vercel en `live`.

Para recuperar una compra que quedó pendiente en la versión anterior, vuelve a abrir UnoMesa con el restaurante desde el que intentaste pagar. En **Suscripción**, toca **Restaurar compras** (*Restore purchases*). La verificación consulta las compras de Apple para ese restaurante. Si Apple confirma un plan vigente para ese restaurante, la aplicación debe abrirlo con los permisos del plan. Puedes probar el botón **Volver a UnoMesa** desde la misma pantalla.

## Gestión de la suscripción con el proveedor original

Esta entrega recupera la gestión por tienda de la versión anterior al rechazo de App Review. El restaurante conserva un único plan comercial. Su propietario y su equipo pueden usar el plan en la web, en iOS y en Android con sus permisos habituales. Las compras de Apple se administran en Apple, las de Google Play en Google Play y las de la web en UnoMesa con Lemon Squeezy. Al terminar el período pagado, el propietario puede contratar de nuevo con ese mismo proveedor.

Si antes de esta actualización el restaurante llegó a pagar con un segundo proveedor, conserva ese contrato confirmado. Si únicamente abrió la pantalla de otra tienda, la gestión sigue correspondiendo al proveedor con el que tenía su contrato.

## Instalación sobre la versión con SQL 85

1. Ejecuta únicamente **86_GESTION_CON_PROVEEDOR_ORIGINAL.sql** en el mismo proyecto de Supabase que utiliza la aplicación. La instalación actualiza las reglas de facturación. Conserva las filas existentes y las exenciones de los restaurantes.
2. Publica en el proyecto habitual de Vercel el contenido de **UnoMesa_Vercel_Verificacion_89.zip**. Conserva la configuración comercial de las tiendas en producción.
3. En Xcode, abre el proyecto de **UnoMesa_iOS_Build_42.zip** y sube el build 42 a TestFlight. Esta entrega incluye la animación de apertura del build 41. Android utiliza la actualización web y las reglas de Supabase con su versión publicada.

## Qué comprobar en TestFlight

Entra como propietario de un restaurante de prueba que aún pueda contratar con Apple. Toca **Suscribirse**. Si el dispositivo conservaba información de una cuenta de compras anterior, UnoMesa consulta a Apple de nuevo antes de decidir si puede abrir la compra. Tras la confirmación deben abrirse los módulos del plan. Desde **Configuración → Suscripción**, la gestión de ese plan corresponde a Apple. Una compra de TestFlight concede acceso de prueba en la sesión verificada y la facturación comercial del restaurante sigue a su proveedor real.

Los apartados siguientes documentan versiones anteriores.

# Acceso al restaurante después de una compra · iOS 1.0 (39)

Esta entrega usa el mismo restaurante en TestFlight y en la aplicación pública. Una reserva guardada en TestFlight forma parte del calendario real. El cobro de prueba de Apple habilita temporalmente las funciones del plan en la sesión del propietario que presenta el comprobante firmado por StoreKit. La facturación comercial del restaurante sigue a su proveedor real.

## Instalar en el orden indicado

1. En el SQL Editor de Supabase ejecuta **83_ACCESO_TESTFLIGHT_POR_SESION.sql** completo, después de las migraciones 76 a 82. Es el único SQL nuevo. Prepara el acceso por sesión y los controles de las funciones de la aplicación. Si Supabase informa un error en la transacción, guarda el mensaje completo antes de continuar. El instalador anterior de suscripciones cubre hasta el SQL 82.
2. Publica este proyecto en el Vercel habitual de UnoMesa y conserva las variables comerciales de las tiendas. Apple debe estar habilitado con `APPLE_BILLING_ENABLED=true` y `APPLE_BILLING_MODE=live`.
3. Abre el proyecto **UnoMesa_iOS_Build_39.zip** en Xcode y sube el build 39 a TestFlight. Instálalo en el iPhone. El dominio, la cuenta de UnoMesa y el equipo de firma son los habituales.

## Comprobar el resultado

Abre UnoMesa con el propietario de tu restaurante. La app verifica las compras vigentes de esa instalación. Si ya confirmaste el plan y sigue vigente, puedes usar **Restaurar compras** para recuperarlo o **Reintentar acceso** si la activación se interrumpió. Al confirmar una compra nueva se abre Reservaciones con los módulos del plan. Puedes verificar una reserva ya existente antes de decidir si quieres guardar un cambio real.

Para cambiar una suscripción activa de Apple, usa **Cambiar en App Store**. Si Apple programa la modificación para la próxima renovación, UnoMesa muestra el plan actual hasta esa fecha. Cancelar la renovación conserva el período que Apple confirma como vigente.

La compra real en App Store usa la facturación comercial de siempre y habilita el plan para los usuarios y dispositivos autorizados. Un pago simulado habilita únicamente una sesión de prueba que presenta el comprobante de ese restaurante y vuelve a verificarlo mientras se usa. Los vencimientos comerciales y las dos exenciones Advanced permanentes siguen sus reglas existentes.

## Entregas anteriores

## 2 de diciembre de 2026 · Comprar con Apple al vencer un plan web

Publica este proyecto en el mismo proyecto de Vercel y conserva `APPLE_BILLING_ENABLED=true` y `APPLE_BILLING_MODE=live`. Esta actualización usa las migraciones de suscripciones 76 a 82 de la entrega anterior. Si ya están instaladas, puedes continuar con el despliegue web. El cambio en StoreKit se distribuye con el proyecto iOS 1.0, build 37. Abre `UnoMesa.xcodeproj` de ese ZIP, firma con el equipo habitual, archívalo, súbelo a App Store Connect y actualiza UnoMesa desde TestFlight. Para esta corrección puedes conservar la versión Android que ya usas.

Para probar el caso del video, entra con la misma cuenta de UnoMesa que tenía el pago web vencido y elige un plan en **Suscripción**. Si el grupo de suscripción de Apple está disponible, debe abrirse la hoja de compra del sistema. Al confirmar en TestFlight, comprueba que el plan elegido aparezca como prueba de Apple. Si Apple tiene una suscripción vigente en ese grupo vinculada a otro restaurante, la app muestra cómo resolver esa situación. La grabación del build 35 por sí sola no permite identificar el titular de la compra.

## Recuperar o cambiar una suscripción de UnoMesa

### Instalación en una cuenta existente

1. Abre una consulta nueva en el SQL Editor de Supabase y ejecuta **Actualizar_Suscripciones_UnoMesa.sql**, incluido también en este proyecto. El instalador detecta las actualizaciones de facturación ya instaladas, ejecuta las que faltan en orden y comprueba el resultado en una sola transacción. Se puede ejecutar de nuevo. Requiere el esquema de facturación y multisucursal original de UnoMesa.
2. Despliega este proyecto en el mismo proyecto de Vercel. El cambio de la web y del servidor llega también al contenido que carga la app iOS existente (build 36). Conserva la configuración de producción de cada tienda.
3. El proyecto **UnoMesa_Android_Recuperar_Suscripciones.zip** contiene la actualización Android para los pagos diferidos y los intentos en los que Google Play no llegó a abrir la ventana de compra. Se distribuye a través de Google Play. La corrección del intento bloqueado en el video se aplica con Supabase y Vercel.

### Qué hace el propietario del restaurante

Cuando la renovación está cancelada pero el período pagado sigue vigente, abre **Gestionar suscripción** con el proveedor que hizo el cobro. Después de que ese proveedor confirme el vencimiento efectivo, abre **Suscripción** con la misma cuenta de UnoMesa, actualiza el estado si hace falta y elige el plan en iOS, Android o la web. Se puede volver al proveedor original. El restaurante conserva su historial.

Si un intento anterior dejó la pantalla esperando a Apple, revisa las suscripciones, el historial de compras y las aprobaciones pendientes en las cuentas de Apple usadas en tus dispositivos. Desde la pantalla **Suscripción** del restaurante en la web también puedes elegir **Revisar mi historial de compras de Apple manualmente**. Si confirmaste que no aprobaste esa compra ni tienes pagos pendientes, marca ambas casillas y pulsa **Descartar intento y elegir proveedor**. A continuación elige dónde comprar. Si encuentras una suscripción o un pago pendiente, consulta su estado en la cuenta que la compró y usa **Restaurar compras** en iOS cuando corresponda.

Las pruebas de TestFlight se comprueban en el entorno de Apple para pruebas. El sitio web y las apps públicas aplican la suscripción comercial cuando reciben una compra real verificada para ese restaurante. En la compra real se muestra el plan pagado. Una compra asociada a otro restaurante conserva su propietario original.

## Historial de actualizaciones anteriores

## 1 de diciembre de 2026 · Compra de prueba y cambio de proveedor

En Supabase, instala **79_PRIMER_INTENTO_GOOGLE_PLAY.sql** después de la migración 78. Luego publica este proyecto en Vercel. La migración 79 registra una función para los próximos intentos de compra en Google Play. Al instalarla se conservan todas las filas existentes. Un intento anterior cuyo resultado sigue sin conocerse requiere comprobar la compra en la tienda de origen.

Si tienes dudas sobre las migraciones instaladas, esta consulta de solo lectura muestra si existe la función de cada versión. Si falta la 77 o la 78, aplica los archivos numerados correspondientes en orden antes del 79.

```sql
select
  to_regprocedure('public.v2_billing_can_write_single_before_77(uuid)') is not null as instalada_77,
  to_regprocedure('public.v2_billing_arm_handoff(uuid,uuid,uuid,text,timestamptz,uuid)') is not null as instalada_78,
  to_regprocedure('public.v2_billing_first_google_attempt(uuid,uuid,uuid,uuid)') is not null as instalada_79;
```

En TestFlight, si una compra ya está vinculada a otro restaurante, conserva el usuario de UnoMesa. Para probar una primera compra, usa una cuenta Sandbox de Apple sin historial en el iPhone de prueba y pulsa **Restaurar compras**. Cuando el dispositivo indique que ese restaurante está libre para comprar, selecciona un plan. Tras confirmar el pago en la hoja de Apple, verifica que UnoMesa muestre el plan elegido, el estado activo y la indicación de compra de prueba.

Para cambiar de proveedor de una suscripción real, cancela la renovación en el proveedor de origen. El restaurante conserva el acceso durante el período pagado. Una vez que el proveedor confirme el vencimiento, el propietario puede volver a contratar en la misma plataforma o elegir otra desde el mismo restaurante.

## 1 de diciembre de 2026 · Compras de prueba que vuelven a aparecer en iPhone o iPad

Publica este proyecto en Vercel y abre **Suscripción → Restaurar compras** en TestFlight. Si Apple devuelve una transacción de prueba del restaurante y confirma que tanto esa transacción como la suscripción ya terminaron, UnoMesa puede cerrar la transacción pendiente. Después, toca **Suscribirse** para iniciar una compra nueva. Los días restantes de prueba se calculan sobre el vencimiento original. Esta entrega utiliza la aplicación iOS y el esquema SQL existentes.

## 1 de diciembre de 2026 · Recuperación de compras de Apple y arranque en iOS

Despliega este proyecto en Vercel. Esta corrección utiliza el esquema de pagos existente y no añade migraciones SQL. En el iPhone, abre la pantalla de suscripción con la cuenta del restaurante y toca **Restaurar compras**. Si Apple devuelve una transacción vigente de ese restaurante, UnoMesa verifica el plan y su fecha de vencimiento. El cambio visual de arranque se distribuye en el proyecto iOS 1.0, build 36.

Durante la prueba gratuita, el inicio y la pantalla de suscripción muestran los días restantes según la fecha de vencimiento de la cuenta. Una compra cancelada, fallida o vinculada a otro restaurante conserva ese contador. Una compra vigente verificada para el restaurante muestra el plan adquirido. En TestFlight el plan verificado se identifica como compra de prueba.

## Historial de pagos de producción de Apple y Google Play

La guía vigente para la publicación es **REVISION_APPLE.md**. Para esta actualización se utiliza el archivo **76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql**.

ACTUALIZACIÓN 27 NOV 2026 · Deshacer en Horarios
Leer 00_DESHACER_HORARIOS_2026-11-27.txt. Primero ejecutar 72_DESHACER_HORARIOS.sql en Supabase y después publicar esta web en Vercel. La instalación conserva todos los horarios existentes. No requiere nueva versión iOS/Android.

ACTUALIZACIÓN 27 NOV 2026 · Reportes consolidados
Ver 00_REPORTES_CONSOLIDADOS_2026-11-27.txt. Resumen del período, desglose y exportación coherentes. Publicar solo web en Vercel, sin SQL ni nuevas builds móviles por este cambio.

ACTUALIZACIÓN 27 NOV 2026 · Plano móvil y Buzón
Ver 00_PLANO_MOVIL_Y_BUZON_2026-11-27.txt. Sólo interfaz web: Vercel, sin SQL ni cambios de datos.

## 26 noviembre 2026 — Mesas disponibles y publicación solo en Vercel
Leer **00_RESERVAS_MESAS_2026-11-26.txt**. El aviso de reservaciones considera las mesas: mesas distintas en la misma área no generan un cruce; área completa incluye todas sus mesas. **Publicar solo esta web en Vercel: no requiere SQL ni nuevas builds móviles.** También quita el aviso de demora del servidor dentro de las apps actuales. Las builds móviles anteriores quedan disponibles para quitar adicionalmente el aviso nativo de 25 segundos cuando la web aún no carga.

## 26 noviembre 2026 — Carga silenciosa en web, iOS y Android
Leer **00_CARGA_SILENCIOSA_2026-11-26.txt**. Publicar la web y compilar las nuevas apps: iOS 1.0 (31), Android 1.0.16 (17). La pantalla de apertura espera acceso y datos, sin avisos de demora, con recuperación automática. **No requiere SQL.** Las instrucciones anteriores se conservan como historial.

## 23 noviembre 2026 — Movimiento directo en el calendario
En **Horarios → Seleccionar casillas**, marca con toques/clics o deslizando, pulsa **Mover** y toca la casilla de destino. Todo el grupo se guarda directamente, también en otro empleado, sin formularios de empleado o fecha. Se conserva el orden y los espacios. Un grupo puede continuar en el mes siguiente: por ejemplo, los siete horarios del 23–29 de noviembre, trasladados al día 30, ocupan del 30 de noviembre al 6 de diciembre. Ningún horario de destino existente se sobrescribe.

Publica la web en Vercel. No hay SQL nuevo ni cambios en datos de producción. Se conservan las correcciones previas de acceso y conexión y los permisos existentes. Consulta **00_SELECCION_Y_MOVIMIENTO_HORARIOS.txt** para el alcance de las pruebas y **00_ACCESO_Y_CONEXION_2026-11-23.txt** para el ajuste anterior. La compilación mantiene la advertencia preexistente sobre Next.js 16.4.3.

## 19 noviembre 2026 — Selección de mesas con el dedo
Despliega esta versión web en Vercel y vuelve a abrir UnoMesa. Este cambio no necesita SQL ni recompilar los contenedores iOS/Android que cargan la web.

Un toque en una mesa abre sus reservaciones y la opción **Reservar esta mesa**, según los permisos del usuario, tanto en **Mapa completo** como en **Mesas por área**. Los pequeños movimientos del dedo no se confunden con arrastrar; arrastrar y ampliar con dos dedos siguen disponibles. La selección en formularios también responde al toque una sola vez.

Validación: 10 pruebas de gestos, 29 regresiones del plano y compilación de producción correctas. Se verificaron los paneles y la mesa propuesta para una nueva reserva con componentes reales y eventos táctiles simulados. Falta la comprobación en un teléfono físico.

## Cotizaciones: actualización sin saltos de pantalla
Despliega esta versión web en Vercel. Este ajuste no requiere SQL ni volver a subir las apps móviles que cargan la web. La lista conserva las acciones mientras consulta cambios y mantiene la fila a la vista al editar. Al convertir se sigue abriendo la reservación creada.

## Turnos por área y asignación desde el teléfono
1. Ejecuta **70_TURNOS_POR_AREA.sql** en el SQL Editor de Supabase y despliega la web en Vercel. Si usas la selección múltiple, mantén instalada también la actualización 69.
2. La instalación asocia cada turno a las áreas donde ya aparece en horarios de esta sucursal. No cambia horarios guardados. En **Configuración → Horarios → Turnos**, usa **Ver turnos → Sin clasificar** para completar los que no tienen historial de área. En **Disponible en**, elige una o varias áreas; selecciona **Todas las áreas** únicamente para un turno compartido.
3. En **Horarios**, puedes ver todas las áreas o una sola. Toca una casilla para abrir el día y el empleado correctos. Para añadir desde el panel, elige área, empleado y turno. **Seleccionar varios empleados** sirve para asignar al grupo; **Color, comida y notas** reúne los detalles opcionales. Una selección que abarca varias áreas solo ofrece turnos válidos para todas ellas. Siguen disponibles descanso, permiso y vacaciones.
4. El filtro organiza la asignación; no cambia los permisos de los usuarios ni la impresión. Los cambios de áreas de un turno se aplican a nuevas asignaciones. Un horario anterior se conserva aunque después se quite el área de su turno.

## Selección múltiple en Horarios
1. Ejecuta **69_SELECCION_HORARIOS.sql** en el SQL Editor de Supabase. Instala una función para guardar el grupo en una transacción; instalarla no modifica los datos existentes.
2. Despliega esta versión web en Vercel.
3. En **Horarios → Seleccionar casillas**, toca o desliza sobre las fechas y empleados que necesites. En computadora, Mayús + clic marca un bloque. **Modificar** cambia el campo elegido en las casillas marcadas. **Mover** activa la elección directa de destino en el calendario descrita al inicio de este documento. Si un destino está ocupado por otro horario, no se mueve ninguna casilla.

## Apertura y búsqueda de toda la sucursal
Suba este proyecto web a Vercel. No requiere SQL, cambiar datos ni recompilar los contenedores iOS/Android que abren la web.
La cortina espera a que la primera pantalla autorizada termine su carga inicial, también cuando no hay reservaciones. La lupa de arriba consulta clientes, reservaciones y cotizaciones de la sucursal activa por nombre, teléfono o número de cotización. En móvil aparece solo el icono. Los filtros de cada módulo siguen disponibles.

15 NOVIEMBRE 2026 — Opciones de documentos y apertura
- Reservaciones: «Todo», «Solo reservaciones» y «Solo resumen» al imprimir o descargar. Cada documento nuevo inicia con todas sus columnas disponibles marcadas.
- Cotizaciones: Antes del primer pago, «Anticipo a pagar» indica qué porcentaje del saldo se solicita como anticipo. Cuando el porcentaje pactado usa otra base, también se indica esa base. Los pagos y los cálculos no cambian.
- Apertura de Editar, Pendientes y opciones sin desplazamiento de entrada. No hay SQL adicional.

15 NOVIEMBRE 2026 — Documentos y formularios
- En cotizaciones, el pago recibido se descuenta arriba del saldo. El aviso verde azulado debajo del saldo solo aparece antes de recibir un anticipo y si el restaurante lo tiene activado.
- Cada impresión, PDF o Excel de reservaciones comienza con todas las columnas disponibles, también desde el plano. Las exclusiones son solo para ese documento.
- Los formularios de cotización y reservación conservan la posición mientras se actualiza la disponibilidad de mesas.
- Para estos tres ajustes solo hay que desplegar la web. No hay SQL nuevo; las instrucciones de la actualización anterior se mantienen debajo.

15 NOVIEMBRE 2026 — Anticipo a pagar en cotizaciones

1. Antes del despliegue, ejecute **68_PREFERENCIAS_ANTICIPO.sql** en el SQL Editor del proyecto UnoMesa de Supabase. Instala la función de preferencias; ejecutarlo no modifica cotizaciones ni pagos.
2. Despliegue el proyecto web actualizado en Vercel. En **Editar cotización → Anticipo sugerido**, los interruptores **Incluir propina** y **Mostrar en PDF e impresión** guardan el ajuste del restaurante en ese momento. El mismo ajuste se usa al abrir o volver a imprimir cualquier cotización de ese restaurante. También se pueden configurar en **Configuración → Cotizaciones → Anticipos**.
3. Con la opción visible, el documento muestra **Anticipo a pagar** únicamente mientras no haya un anticipo recibido y el importe sugerido sea positivo. Al registrar cualquier importe mayor a cero desaparece el aviso en la vista previa, el PDF y la impresión, aunque no alcance el porcentaje pactado. El saldo descuenta solo lo recibido. Ocultar la línea no borra pagos. **Quitar anticipo** sigue quitando el pago de esa cotización al pulsar **Guardar**, con la sincronización habitual si tiene una reserva vinculada. Las notas escritas para el cliente permanecen intactas. Los PDF ya descargados no se modifican.

12 NOVIEMBRE 2026 — Revisar diferencias antes de vincular
1. En Supabase → SQL Editor, ejecute completo 66_VINCULACION_REVISADA.sql (requiere la actualización 61). Instalarlo no cambia reservas ni cotizaciones existentes.
2. Publique la web de este ZIP en Vercel y actualice la página. Se conserva la actualización 65 de seguridad y sincronización; si aún no la instaló, siga las instrucciones de abajo.
3. Desde Reservaciones o Cotizaciones, seleccione un documento libre y pulse Revisar vínculo. Compare Actual / Al vincular. Solo Confirmar vínculo guarda la relación. Consulte VINCULACION_EVENTOS.md.

12 NOVIEMBRE 2026 — Historial de seguridad y listado de reservaciones

1. En el proyecto de UnoMesa de Supabase, abre SQL Editor y ejecuta completo 65_HISTORIAL_SEGURIDAD.sql. Instala una función de consulta; no edita, restaura ni elimina reservas.
2. Sube los cambios de esta carpeta al repositorio web conectado a Vercel. Cuando el despliegue de producción esté listo, vuelve a abrir UnoMesa en las computadoras.
3. Con una cuenta administradora, entra a Configuración → Seguridad → Historial de cambios. Busca por nombre anterior o actual y abre «Ver detalle del movimiento». El ID distingue dos reservas con el mismo nombre. «Ver solo este registro» sigue ese ID. La situación actual se consulta al abrir/actualizar el historial; el movimiento tiene su propia fecha.
4. Prueba la sincronización en dos computadoras con la misma sucursal, fecha y filtros. Crea o edita una reserva de prueba en una y vuelve a la pestaña de la otra. Con conexión, la lista también se consulta cada 45 segundos mientras está visible. Muestra página, total y última consulta. «Actualizar lista» conserva los filtros.

10 NOVIEMBRE 2026 — Ingreso nativo de UnoMesa con Apple (iPhone y iPad).
Lea ACTIVAR_INGRESO_APPLE.md antes del despliegue y de compilar el nuevo build.

Historial de entregas anteriores:
ACTUALIZACIÓN VIGENTE — 28 OCTUBRE 2026
Android 1.0.12 (13), iOS 1.0 (24), web actualizada.
Lea 00_LEEME_INICIO_CONFIGURACION_2026-10-28.txt.
No requiere SQL nuevo. Incluye código fuente; compilar las apps nativas.

HISTORIAL — Las instrucciones siguientes corresponden a entregas anteriores.

## Actualización del 19 de octubre de 2026: varias áreas por reservación

1. En Supabase → SQL Editor, ejecutar completo **61_RESERVAS_VARIAS_AREAS.sql**, incluido en esta carpeta. Requiere los SQL anteriores hasta el 60. No elimina las reservas, cotizaciones, clientes ni los importes existentes.
2. Actualizar la web en Vercel con el contenido de este ZIP.
3. Volver a abrir los formularios. En **Áreas**, marcar una o varias opciones. Al elegir varias, se reservan completas para el mismo grupo y horario. Puede quitar un área o dejar la reserva sin área.

La selección se conserva al editar, en cotizaciones vinculadas, en el plano, en listado, PDF e impresión. El grupo y el anticipo se cuentan una sola vez. La capacidad se suma según las mesas configuradas; si no alcanza, se mantiene la confirmación de asientos adicionales. Se conservan los avisos de cruces de horario.

Para modificar las áreas de una reserva combinada desde el plano, abrir **Editar reserva**. Las apps Android/iOS reciben este cambio al cargar la web actualizada; no hace falta cambiar su firma ni generar nuevas compilaciones por esta función.

La actualización incluye los filtros anteriores de impresión **Todo / Por horario**, con Desde y Hasta.

---

# Impresión de reservaciones por horario · 18 octubre 2026

En Reservaciones → Imprimir, tanto desde Listado como desde Plano, seleccione **Todo** o **Por horario**. La segunda opción muestra **Desde** y **Hasta**. El documento incluye las reservaciones cuya hora de inicio está entre ambas horas, incluidos los minutos de los extremos, y las ordena por fecha y hora. El rango es del mismo día y se aplica a cada fecha seleccionada en el listado.

- También disponible al descargar PDF y en las opciones de resumen/datos completos.
- Listado: conserva fechas y búsqueda, consulta todas las páginas y calcula los totales únicamente con las reservas elegidas.
- Plano: el filtro se aplica a las etiquetas y colores de mesas, al mapa completo, a un nivel o al área actual y a su listado de reservas. Se conserva la distribución de mesas guardada.
- Todo mantiene las reservas sin hora y, en el plano, las que continúan del día anterior. Por horario usa la hora de inicio del día seleccionado; no incluye reservas sin hora ni las iniciadas el día anterior.
- Horas vacías o un final anterior al inicio muestran un aviso y no generan el documento.

Despliegue este proyecto web completo en el mismo proyecto de Vercel. En iOS y Android cierre y vuelva a abrir la app después del despliegue. **Este cambio no requiere SQL nuevo ni recompilar las apps nativas.** No modifica reservaciones, usuarios, pagos ni datos existentes.

Comprobados los límites con PostgreSQL, el orden y los filtros del plano, la compilación de producción y los flujos de impresión/PDF con datos ficticios. No se ha desplegado a producción desde esta entrega.

---

# Corrección adicional · Barra de sucursales · 18 octubre 2026

La barra superior y el selector respetan ahora el modo claro/oscuro. El nombre
y los iconos tienen contraste legible; los nombres largos no desplazan la flecha.

Para este ajuste basta desplegar esta web en el mismo proyecto de Vercel.
Los proyectos Android 1.0.4 (5) e iOS Build 19 de la entrega anterior siguen
vigentes. No requiere SQL ni una nueva versión nativa por esta corrección.

Validado: compilación de producción y 12 casos visuales con ambos temas,
barra de escritorio y menú móvil, en 320/390/1366 px.

---

# Actualización vigente · 18 octubre 2026

Lea **CAMBIOS_2026-10-18.md**. Esta entrega corrige las lupas de los formularios
y los destinos de gestión de suscripciones. Incluye los proyectos compañeros
Android **1.0.4 / código 5** e iOS **Build 19**; Android incorpora el inicio de iOS.

Despliegue primero esta web en el mismo Vercel y después actualice las apps.
**No requiere SQL nuevo.** Las instrucciones que siguen son historial; no
repita migraciones ya instaladas. Android continúa en pruebas cerradas Alpha.

---

## Historial conservado

## Actualización 16 de octubre: sucursales y horarios móviles

- iOS, Android y pantallas estrechas: el selector de sucursal aparece en el menú principal, en Sucursal actual. Conserva los permisos existentes.
- Horarios: deslice hacia la izquierda sobre el nombre del empleado o tóquelo para abrir su asignación. Sobre las fechas se desplaza el calendario.
- Cada calendario se centra en el día actual al abrir; Hoy permite regresar después de explorar. No se recentra durante cada actualización de datos.
- Desplegar este proyecto web en Vercel y cerrar/abrir la app para cargar la interfaz actualizada. No requiere SQL, reinstalación nativa ni cambios en registros guardados.

# Vincular cotizaciones y reservaciones · 15 octubre 2026

Aplique **60_VINCULAR_RESERVAS_COTIZACIONES.sql** antes de desplegar este ZIP completo.
No repita los SQL anteriores ya instalados. La instalación solo cambia funciones,
no registros guardados. Al vincular o guardar una cotización, sus datos actualizan
la reserva vinculada. Lea **VINCULACION_EVENTOS.md**.

En iOS/Android actuales, cierre y vuelva a abrir la app tras publicar la web;
no se requiere una nueva compilación nativa para este ajuste.

---

# Registro y confirmación · 14 octubre 2026

Ejecute **59_REGISTRO_REINTENTO_SEGURO.sql** y despliegue esta versión completa.
No repita SQL anteriores ya instalados. El nuevo SQL no borra datos ni reinicia pruebas.
Vea **REGISTRO_CORREO.md** para verificar SMTP y los reintentos.

---

# Actualización vigente · Usuarios y sucursales · 13/10/2026

1. Si ya aplicó SQL 56 y 57, ejecute **solo `58_USUARIOS_SUCURSALES.sql`**. Si aún no aplicó 57, ejecute primero 57 y después 58. No vuelva a ejecutar los SQL anteriores.
2. Suba este proyecto completo al mismo proyecto de Vercel, conservando sus variables.
3. Abra Configuración → Usuarios → Invitar usuario o Editar → **Sucursales permitidas**. El propietario principal marca locales y roles. Los administradores locales solo gestionan su sucursal.
4. En iOS y Android cierre y vuelva a abrir la app tras publicar la web. Este cambio no necesita recompilar los proyectos nativos actuales.

La aceptación de la invitación muestra empresa, sucursales y roles. Para incluir el resumen además dentro del correo, hay un bloque opcional y pasos en `MULTISUCURSAL_CONFIGURACION.md`. No es necesario para utilizar los permisos.

El SQL 58 no modifica filas existentes al instalar. Los datos comerciales y las exenciones de cobro se conservan. Al guardar cambios de equipo solo se modifican los permisos elegidos. Actualizados el instructivo, tutorial y referencia del asistente. No se han ejecutado migraciones ni publicado cambios en producción desde esta entrega.

---

## Historial de cambios conservados

ACTUALIZACIÓN 2026-10-13: SUSCRIPCIONES WEB / APPLE / GOOGLE PLAY
Lea SUSCRIPCIONES_MIXTAS_CONFIGURACION.md antes de activar cobros.
Instale SQL 55 antes de la web nueva. No reinicia trials ni cambia datos existentes.
Productos, credenciales y pruebas reales de tiendas aún requieren configuración.
Web completa + iOS Build 16 + Android Build 3.

## Conversión a reservación y controles del plano

La conversión abre Reservaciones en Listado, en la fecha del evento, con la nueva reserva resaltada y los filtros visibles. La reserva aparece primero aunque su hora corresponda a otra página. Fecha, hora y duración quedan arriba del mapa; zoom y movimiento, abajo. Aplica al mapa completo y al área individual. No requiere SQL ni modifica datos existentes.

## Descripción del menú en reservaciones — 3 de octubre de 2026

Se corrige al mostrar la descripción el símbolo de cantidad dañado y se eliminan decimales finales innecesarios: «El Chapín × 30». Se aplica al listado, detalles del plano y exportaciones de reservaciones. No modifica el texto almacenado, productos, precios ni cantidades. No requiere SQL.

## Registro repetido y conservación de suscripciones — 3 de octubre de 2026

El servidor comprueba el historial por usuario y correo antes de registrar. Google reutiliza las cuentas existentes y no inicia otra prueba. El registro con contraseña devuelve un aviso para iniciar sesión cuando el correo ya pertenece a un miembro. Los conflictos de identidad o accesos desactivados no crean restaurantes nuevos. Las consultas fallidas no se consideran cuentas nuevas.

Las cuentas existentes cargan directamente su restaurante y facturación sin ejecutar funciones de creación. No se cambian fechas, planes, pagos ni exenciones. No requiere SQL. No elimina ni fusiona posibles duplicados creados anteriormente: esos casos requieren diagnóstico individual.

## Todas las mesas seleccionadas — 3 de octubre de 2026

Si una selección contiene todas las mesas de un mismo salón, su etiqueta muestra «Área completa» (o «Entire area» en inglés). Se aplica a cotizaciones, vista previa, PDF, impresión y los demás lugares que comparten la etiqueta de ubicación. Las selecciones parciales siguen mostrando las mesas. No se modifica la selección guardada ni se requiere SQL.

## Corrección de consulta de mesas en cotizaciones — 3 de octubre de 2026

Se corrige la lectura de cotizaciones antiguas cuya selección del plano contiene únicamente metadatos de revisión y no una lista de mesas. El listado conserva las etiquetas de mesas individuales, área completa y sin área. Los errores reales de consulta se siguen mostrando, ahora como alerta de error.

Esta actualización no agrega ni modifica SQL y no cambia datos almacenados. Se despliega el ZIP en el mismo proyecto Vercel, conservando sus variables de entorno.

# Reservas anteriores sincronizadas como área completa

Una reservación que tiene área guardada y todavía no tiene asignación individual en el plano se muestra automáticamente como **área completa ocupada**, desde su hora de inicio durante la duración predeterminada del restaurante (180 minutos si no la cambió). Aplica incluso si el área aún no tiene mesas; al agregarlas, quedan cubiertas por esa reserva. Las reservas con mesas ya asignadas mantienen exactamente esas mesas y su duración. Canceladas no bloquean disponibilidad y una reserva sin hora no se interpreta como ocupada todo el día. Sin mesa ni área continúa disponible como opción inicial de los formularios.

Esta sincronización es de consulta: no migra ni reescribe registros existentes. También se refleja en agendas, listados, formularios al editar y PDF/impresión. Al guardar una reserva con área y sin mesas individuales se interpreta como área completa; para dejarla sin ubicación use Sin mesa ni área. Esta indicación actualiza la explicación histórica anterior que decía que las reservas de área no ocupaban el salón.

---

# Guía práctica para armar el plano

Al entrar por primera vez a Editar plano, se abre una guía de cinco pasos: área, nivel, mesas, mapa completo y guardar. Siguiente paso abre la vista correspondiente. Se puede cerrar con Seguir sin guía y recuperar con Guía paso a paso. La preferencia se recuerda en este navegador. Los cambios solo se guardan al confirmar Guardar plano; abrir o recorrer la guía no modifica datos. Disponible en español e inglés, escritorio, tablet y móvil. Instructivo y asistente incluyen los mismos pasos.

---

# Contorno ajustado y cambio de nivel del área · 2 de octubre de 2026

En Mesas por área, el contorno se ajusta automáticamente al conjunto de mesas, incluyendo su tamaño, giro y un margen para sillas. Conserva sus posiciones y capacidades; se refleja también en el formulario y en la exportación de esa vista del plano.

En Editar plano → Mesas por área, elija el área y cambie **Nivel del área**. Pulse Guardar plano para confirmar. El área se traslada con sus mesas y conserva los vínculos de reservas y cotizaciones. Puede hacerlo también desde Mapa completo, donde se agregan y nombran los niveles. Estos ajustes no requieren otro SQL.

---

# Formularios sin área y permiso de edición del plano · 2 de octubre de 2026

Reservaciones y cotizaciones nuevas empiezan en **Sin mesa ni área**. Puede guardar así o elegir ubicación. Esa opción limpia área y mesas del borrador; editar un registro conserva su asignación hasta guardar el cambio. Se mantienen cliente, fechas, importes y demás información del evento.

**Editar plano es únicamente para Administrador y Gerente**, desde Reservaciones o Configuración. Operador conserva la operación de reservas y sus mesas; Solo lectura consulta. Soporte temporal tampoco puede cambiar el diseño. Aplique **47_PERMISOS_EDITAR_PLANO.sql** para hacer cumplir esta regla también al guardar en Supabase. Si ya tiene 43–46, aplique solo 47. El SQL 47 ajusta únicamente una función de autorización del plano; no cambia tablas, columnas, registros, pagos ni exenciones. Los SQL anteriores permanecen intactos.

También incluye Teléfono separado en PDF/impresión y fecha siempre visible arriba de Anterior/Siguiente. Esos dos ajustes y la opción Sin mesa ni área no requieren SQL adicional.

---

# Reservaciones: teléfono en documentos y fecha visible · 2 de octubre de 2026

PDF e impresión incluyen Teléfono/Phone como columna independiente en los listados de reservaciones y los documentos del plano que incluyen reservas. Conserva el número guardado y su código de país; un guion indica que no hay teléfono. La fecha del listado está siempre visible arriba de Hoy, Anterior y Siguiente, y puede cambiarse directamente. El instructivo y asistente se actualizaron.

Esta corrección no requiere SQL nuevo ni modifica registros. Si el plano aún no está instalado en el proyecto activo, sigue aplicando la activación 43–46 descrita abajo; no repita lo ya instalado.

---

# UnoMesa funcional — plano de mesas integrado · 2 de octubre de 2026

Esta entrega incorpora al proyecto funcional las mejoras aprobadas del plano, formularios, Configuración, menú ocultable, PDF/impresión y landing. Incluye las mesas reservadas en azul intenso con texto blanco. Disponible en Basic, Intermediate y Advanced con los permisos existentes.

**Lea ACTIVAR_PLANO_MESAS.txt para esta actualización.** Si el Supabase del proyecto activo todavía no tiene las ampliaciones del plano, aplique únicamente los archivos pendientes de **43 → 44 → 45 → 46**, en ese orden. No vuelva a ejecutar los SQL antiguos de instalación, Google o pagos. Si los cuatro ya están instalados en ese mismo proyecto, no los repita; aplique solo el nuevo 47 para el permiso de edición descrito arriba.

Las áreas activas de Configuración → Reservaciones aparecen automáticamente en el plano sin duplicarse y sin crear mesas. Las reservas anteriores mantienen sus datos y su área; ahora el mapa interpreta las que no tienen mesas individuales como área completa durante su horario, sin escribirles asignaciones. Agregue mesas desde Editar plano cuando corresponda.

Los SQL incluidos conservan exactamente su contenido anterior. El comentario histórico de exclusividad de prueba en 43/44 corresponde a la evaluación anterior; Marcelo autorizó incorporar el plano al funcional el 2 de octubre. La ampliación usa objetos v2_floor_* separados; no sustituye la estructura existente. No cambia planes, exenciones, pagos, acceso Google, Pixel ni Vercel Analytics.

Actualice el **mismo proyecto Vercel**, con las mismas variables y la misma conexión Supabase. La carpeta interna sigue siendo MRMAA_PRUEBAS 26 para conservar la ruta existente; copie su contenido dentro de la carpeta que ya usa Vercel, sin anidarla otra vez. Este ZIP no publica el sitio ni ejecuta SQL automáticamente.

Las secciones siguientes son el historial de entregas anteriores. Sus frases «sin SQL nuevo» corresponden a esas entregas, no a la primera activación del plano.

---

# Crear o cambiar contraseña desde Cuenta · 30 de septiembre de 2026

En **Configuración > Cuenta** se puede crear una contraseña de UnoMesa para una cuenta de Google, o cambiar una contraseña existente. El formulario pide la contraseña nueva dos veces y no permite guardar si no coinciden o no cumple los requisitos. Tras crearla, se muestra Cambiar contraseña. El acceso con Google continúa disponible y su contraseña de Google no cambia.

Cada usuario gestiona únicamente su propia contraseña. Los colaboradores también tienen Cuenta con esta opción personal, sin recibir permisos para administrar usuarios, cambiar el correo del administrador, transferir ni eliminar la cuenta. Se mantienen la sesión vigente, la verificación en dos pasos y las reglas de seguridad de Supabase; si el servicio exige contraseña actual o un código reciente por correo, se solicita en el mismo formulario. La confirmación de guardado aparece arriba y los campos se vacían al completar o cancelar.

**No requiere ejecutar SQL ni cambiar la estructura existente.** Actualice la misma aplicación de Vercel con las mismas variables. No cambia clientes, cotizaciones, restaurantes, planes ni exenciones del piloto. El cambio de contraseña lo realiza Supabase Auth sobre la cuenta autenticada, sin restablecimientos administrativos. Se conserva la recuperación de contraseña desde el ingreso.

Verificación local: pruebas de autorización, confirmación, rechazo de solicitudes para otras cuentas, sesiones revocadas, MFA, límites de intentos y restricciones del proveedor; pantallas en español/escritorio e inglés/móvil oscuro; cuentas de Google, correo, gerente y solo lectura; compilación de producción. Las pruebas usan servicios simulados; no se cambió ninguna contraseña real ni se enviaron correos a clientes.

---

# Logo opcional · 30 de septiembre de 2026

En Configuración > General, **Quitar imagen** vacía el logo del negocio. Pulse **Guardar cambios** o **Guardar configuración** para conservarlo así al recargar. Puede subir otra imagen cuando quiera. No requiere SQL ni cambios en la estructura de la base de datos.

---

# Actualización corregida: avisos sin cambios de estructura · 30 de septiembre de 2026

1. **Esta corrección no requiere ejecutar ningún SQL.** Se retiró el SQL 42 de la entrega anterior y se eliminó su dependencia. No ejecutar ese archivo descargado anteriormente. Si Google ya funciona, no repetir su configuración ni los SQL 40/41.
2. Actualizar la misma aplicación de Vercel, conservando sus variables y su conexión con el mismo proyecto Supabase.
3. Abrir Cotizaciones. Los avisos activos aparecen abiertos, con Revisar y Quitar. Para volver a mostrar avisos ya quitados, pulsar **Recuperar avisos quitados**. La opción aparece cuando existen cotizaciones pendientes con un aviso quitado y evento hoy o en los próximos cinco días. Si hay más de 50, se recuperan hasta 50 por clic.

Se usa únicamente `reminder_dismissed`, que ya existe en la estructura exportada. No se añaden columnas, tablas, funciones, reglas ni políticas. Abrir la pantalla, recargar y Revisar no modifican cotizaciones. Quitar pone la marca en verdadero y Recuperar la pone en falso; ambas acciones conservan cliente, importes, fecha de creación, estado y demás contenido de la cotización. Los permisos existentes se mantienen. Los avisos quitados permanecen quitados al recargar o abrir otra computadora hasta que alguien con permiso los recupere.

La etiqueta **Creada** muestra fecha y hora del mismo registro, con el formato 12/24 horas configurado. Actualmente ambas se presentan en la zona horaria del dispositivo; el país del restaurante no configura una zona horaria. Las horas de eventos y turnos conservan el valor introducido. No se cambia la fecha de creación almacenada.

Las confirmaciones de guardado aparecen flotando arriba durante cinco segundos, con cierre manual. Se mantienen mientras el cursor o el foco estén sobre el aviso. Incluye configuración, menús, empleados, turnos, horarios, clientes, cotizaciones y reservas. Los errores e instrucciones que requieren acción permanecen en su sección.

Se conserva el acceso con Google, Inicio rápido, menús con buscador y scroll, vista previa y navegación a la reserva convertida. Verificación local: lectura, recuperación y descarte probados contra las 30 columnas y tipos de la exportación, sin migraciones; comprobación de que solo cambia la marca, aislamiento entre restaurantes, exclusión de papelera/convertidas/fechas fuera del rango y lotes de 50. Flujos con servicios simulados en navegador para español/escritorio e inglés/móvil oscuro y compilación de producción verificados. Este ZIP no publica el sitio ni ejecuta modificaciones en Supabase.

---

# Actualización anterior: Google directo al dashboard · 30 de septiembre de 2026

**Para activar Google, siga `ACTIVAR_GOOGLE_UNOMESA.md`.** Esta entrega requiere el SQL 40 (si no está aplicado) y después **41_GOOGLE_ACCESO_DIRECTO.sql**. El apartado anterior sobre “no requiere SQL” más abajo se refiere únicamente al cambio de marca.

Las cuentas nuevas de Google reciben 10 días de Advanced y entran directamente al dashboard, con Inicio rápido visible. Los datos del restaurante se completan después en Configuración. Se conservan los cambios de menús (buscador, cinco filas con scroll y guardar arriba/abajo), vista previa de cotizaciones, avisos abiertos y navegación a la reserva recién creada.

El ZIP no publica el sitio ni ejecuta cambios en Supabase. No aplicar todos los SQL incluidos indiscriminadamente.

---

# UnoMesa — cambio de marca preparado para el 25 de septiembre de 2026

## Revisión de inglés — 26 de septiembre de 2026

El registro muestra «Start your free trial.» al elegir inglés y conserva el idioma elegido al crear la cuenta. Se revisaron acceso, recuperación, confirmación de contraseña, avisos de suscripción y mensajes de operación; se completaron traducciones faltantes, incluidas referencias de error y títulos de cotizaciones. Español es el idioma automático de los países hispanohablantes (incluido Puerto Rico); el resto usa inglés. Si no se puede detectar el país, se usa inglés. La elección manual o preferencia guardada de la cuenta tiene prioridad. Se mantiene la versión en español. Esta revisión no requiere ejecutar SQL. Conserva las rutas de autenticación, CAPTCHA, cobros, analíticas y registros existentes.


Base: última versión disponible de MRMAA_NUEVO_REVISADO.zip (versión 66). Este paquete prepara el cambio; no modifica por sí solo Vercel, DNS, Supabase, Lemon Squeezy ni los buzones de correo.

## Qué contiene

- Logo aprobado de UnoMesa en landing, registro, ingreso, recuperación/activación de acceso, panel, soporte y páginas legales. Letras claras sobre fondos oscuros.
- Favicon, icono de aplicación y Apple icon con solo la mesa y el número 1.
- Video y portada con la marca nueva; mismos ejemplos y funciones.
- Marca visible actualizada en ayuda, tutorial, asistente, avisos, documentos y exportaciones. Los logos de los restaurantes y sus cotizaciones se conservan.
- Contacto: support@unomesa.com. Sugerencias: suggestions@unomesa.com. Remitente configurable para códigos: passcode@unomesa.com.
- Correos generados por la aplicación con encabezado UnoMesa y alternativa de texto plano. Los códigos, vencimientos, destinatarios de seguridad y enlaces conservan su lógica.
- Se admiten los dominios exactos unomesa.com y www.unomesa.com para la analítica pública, y pay.unomesa.com para enlaces devueltos por Lemon Squeezy. Se conserva compatibilidad con mrmaa.com y pay.mrmaa.com.

## Lo que se conserva

Mismos planes, precios, prueba de 10 días, doble contraseña, CAPTCHA, recuperación de acceso, invitaciones, 2FA, sesiones, permisos, reservas, cotizaciones, horarios, reportes, cancelación/reactivación de suscripciones, webhooks, avisos de vencimiento y analítica de Meta/Vercel. No se cambia el identificador del Pixel.

No se modifica ningún SQL ni se cambia de proyecto Supabase. No se borran ni migran usuarios, datos, restaurantes, archivos, pagos o suscripciones. La exención del piloto sigue dependiendo de los mismos registros. Los identificadores internos MRMAA (variables existentes, almacenamiento, RPC, metadatos de checkout y formato de respaldo) permanecen para conservar compatibilidad.

**No hace falta ejecutar SQL nuevo por este cambio de marca.** Los SQL ya incluidos son de actualizaciones anteriores; este ZIP no sustituye la instalación de base de datos de un proyecto nuevo.

## Antes del despliegue de esta noche

1. Crear y comprobar la recepción en **support@unomesa.com**, **suggestions@unomesa.com** y **passcode@unomesa.com**. Verificar los remitentes/dominio en el proveedor de correo y completar sus registros DNS requeridos. Comprar el dominio no crea buzones ni autoriza SMTP automáticamente.
2. Añadir unomesa.com y www.unomesa.com al **mismo proyecto Vercel**. Usar los registros DNS que indique Vercel y esperar a que HTTPS esté válido. Conservar mrmaa.com funcionando durante la transición.
3. Añadir el nuevo dominio a los hostnames permitidos del widget Turnstile actual. Conservar las claves existentes y los hostnames anteriores.
4. En Supabase → Authentication → URL Configuration, añadir las versiones nuevas de las Redirect URLs actuales, manteniendo exactamente sus rutas y parámetros. Esta app genera callbacks en la raíz con parámetros como `?reset=1`; copiar la configuración vigente sustituyendo solo el host evita perder esos destinos. Conservar las URLs anteriores mientras existan enlaces pendientes.
5. Mantener el mismo proyecto, claves y datos de Supabase, y la misma tienda/variantes/suscripciones de Lemon Squeezy. No crear productos ni usuarios nuevos para el cambio de marca.

## Variables del despliegue final

Elegir un origen canónico (este ejemplo usa https://unomesa.com) y usarlo de manera consistente.

| Variable | Valor para la nueva marca | Cuándo activarla |
|---|---|---|
| NEXT_PUBLIC_SITE_URL | https://unomesa.com | Cuando el nuevo dominio tenga HTTPS y Auth/CAPTCHA admitan el dominio |
| UNOMESA_PASSCODE_FROM | UnoMesa <passcode@unomesa.com> | Cuando el proveedor SMTP autorice este remitente |
| UNOMESA_SUPPORT_FROM | UnoMesa <support@unomesa.com> | Cuando el proveedor SMTP autorice este remitente |

Los remitentes son exclusivamente passcode@unomesa.com y support@unomesa.com, con esos valores por defecto. Ya no se usa MRMAA_SMTP_FROM como alternativa. Debe autorizar ambos remitentes en su proveedor SMTP antes de desplegar.

Se conservan **MRMAA_SMTP_HOST**, **MRMAA_SMTP_PORT**, **MRMAA_SMTP_USER**, **MRMAA_SMTP_PASSWORD** y las demás variables existentes. Las nuevas direcciones deben estar autorizadas con esas mismas credenciales. Si se cambia de proveedor, actualizar las credenciales solamente cuando se haya comprobado que envían desde ambos remitentes. No poner contraseñas ni claves en el ZIP o en GitHub.

UNOMESA_PASSCODE_FROM se utiliza para códigos de 2FA y cambio de correo. UNOMESA_SUPPORT_FROM se utiliza para notificaciones de soporte y avisos de vencimiento. suggestions@unomesa.com es una dirección de recepción mediante el enlace de ayuda, no necesita una tercera credencial SMTP de la app.

Un cambio en las variables de Vercel necesita un nuevo despliegue para aplicarse.

## Correos de Supabase y cuenta interna de soporte

Los mensajes de confirmación de registro, recuperación e invitación enviados por **Supabase Auth** se configuran por separado. Cambiar allí el nombre a UnoMesa y el remitente a passcode@unomesa.com una vez autorizado. Actualizar el logo y los textos de las plantillas conservando exactamente las expresiones, enlaces y tokens actuales de cada plantilla. No sustituir su flujo de confirmación.

Logo para el encabezado, una vez publicado: https://unomesa.com/brand/unomesa-logo.png. Usar fondo claro, ancho aproximado de 240 px y texto alternativo UnoMesa.

Para trasladar el acceso interno ejecute 37_ACTIVAR_SOPORTE_UNOMESA.sql y siga 38_SOPORTE_UNOMESA_LEER.md. El agente anterior queda deshabilitado y únicamente la cuenta nueva queda autorizada. Las cuentas de Authentication y el historial se conservan.

## Lemon Squeezy

- Cambiar nombre/logo/contacto de la tienda cuando se haga pública la marca. Los IDs de tienda, productos, variantes y suscripciones deben seguir iguales.
- Se puede conservar pay.mrmaa.com durante la transición. El código también acepta pay.unomesa.com cuando se configure correctamente en Lemon Squeezy; no basta con crear un DNS hacia Vercel.
- Mantener el webhook actual operativo mientras se verifica el nuevo dominio. Cuando se cambie, usar la URL HTTPS final **https://unomesa.com/api/billing/webhook**, sin depender de redirecciones. Mantener secreto y eventos del webhook correctos para el mismo entorno (live o test).
- Conservar exactamente las variables LEMON_SQUEEZY_* actuales. Este ZIP no cambia de test a live ni altera precios.
- Comprobar una entrega de webhook aceptada y que la aplicación muestre el plan existente y el botón de gestión. Reenviar un evento previo de la misma suscripción sirve para verificar su procesamiento; no hace falta realizar otro cobro.

## Cómo subir este paquete

La carpeta interna sigue llamándose **MRMAA_PRUEBAS 26** para evitar un cambio innecesario en Root Directory. Se publica UnoMesa aunque el nombre técnico de la carpeta sea el anterior.

Actualizar los archivos dentro de la carpeta que ya utiliza Vercel. No anidar otra copia de todo el proyecto. Si actualmente Root Directory apunta a otra carpeta (por ejemplo PRUEBAS 23), actualizar su contenido con el de este paquete y conservar esa ruta, o modificar Root Directory conscientemente antes de desplegar.

GitHub Desktop: revisar Changes, hacer commit y Push origin. Si la rama está conectada a producción, el push puede iniciar el despliegue; esperar a la ventana de cambio prevista. No subir node_modules, archivos de claves ni salidas de compilación.

## Comprobación al publicar

- Confirmar, desde el dominio nuevo, registro con dos contraseñas, CAPTCHA, email y acceso; verificar también recuperación e invitación.
- Comprobar llegada de códigos desde passcode@unomesa.com y recepción de soporte/sugerencias en sus buzones.
- Abrir una cuenta existente: mismos datos, logo del restaurante, sesiones, permisos y plan pagado; probar abrir la gestión de suscripción sin hacer otro pago.
- Verificar una entrega de webhook y el estado de la suscripción, sin duplicar el cobro.
- Verificar Meta/Vercel en la landing y registro. El código conserva la exclusión de callbacks, tokens y pantallas privadas. Revisar el dominio nuevo en la configuración externa de Meta si hay restricciones de tráfico.
- Revisar logo/favicon y botones en modo claro y oscuro en móvil y computadora.

Al cambiar de dominio, los usuarios pueden necesitar iniciar sesión otra vez: las cookies y el almacenamiento del navegador no se comparten entre mrmaa.com y unomesa.com. Esto no borra sus cuentas ni sus registros.

No redirigir todo mrmaa.com hasta verificar callbacks, correos y webhook. El ZIP no añade una redirección global. Conservar los servicios antiguos durante la transición permite recuperar enlaces ya enviados.

## Alcance de las verificaciones locales

Compilación de producción Next.js completada. 28 pruebas automatizadas aprobadas. Comprobadas las pruebas automatizadas de analítica, dominios de pago, remitentes y formato seguro de correo; compilación TypeScript; registro y contraste de botones con servicios simulados en móvil/computadora. Las integraciones reales de SMTP, DNS, Auth, CAPTCHA y cobro necesitan la comprobación en tu proyecto después de configurar el nuevo dominio.

Referencias oficiales:
- https://vercel.com/docs/environment-variables/managing-environment-variables
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/guides/auth/auth-smtp
- https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/
- https://docs.lemonsqueezy.com/help/webhooks/webhook-requests

El ajuste de contorno también se aplica a Mapa completo y sus PDF por nivel: reduce los márgenes vacíos alrededor de las mesas sin moverlas ni guardar cambios al abrir. El arrastre y la esquina de tamaño siguen el cuadro visible. Las áreas que realmente se superponen conservan su posición hasta que usted las reubique y guarde.


## Ajuste de movimiento, zoom táctil y fechas — 3 de octubre de 2026

- En Mapa completo, el límite de movimiento sigue el contorno visible del área. Se puede llevar ese contorno hasta los bordes del plano sin cambiar el tamaño al arrastrar.
- Cambiar tamaño del área activa la esquina de ajuste. Al soltarla se vuelve al modo mover.
- En Mapa completo y Mesas por área, dos dedos permiten acercar, alejar y recorrer el plano. Este gesto cancela cualquier arrastre iniciado de un área o mesa. El zoom no se guarda como cambio de distribución.
- En el listado, la fecha está encima de Hoy / Anterior / Siguiente. De–a conserva la primera fecha como Desde y agrega solo Hasta a su lado.
- Esta actualización no necesita SQL nuevo. Conserva los SQL incluidos, la estructura existente y los datos; la distribución se guarda únicamente con Guardar plano.


## Controles de disponibilidad junto al plano — 3 de octubre de 2026

Fecha, Hora y Duración se encuentran justo debajo del dibujo, tanto en Mapa completo como en Mesas por área. Las flechas del día y los campos tienen tamaño táctil. Los valores se conservan al cambiar de vista y la duración predeterminada mantiene su guardado habitual. La fecha sigue accesible mientras se actualizan las reservas. Las agendas permanecen al lado cuando hay espacio y debajo en pantallas estrechas. No requiere SQL nuevo.


## Nombres de áreas discretos — 3 de octubre de 2026

En Mapa completo, los nombres se muestran en una sola línea, con tamaño discreto y cerca de los bordes, evitando las mesas y otras etiquetas. Si no queda espacio libre, se usan los márgenes exteriores. Los nombres completos y el estado siguen disponibles al consultar el área. Nombres permite ocultar o mostrar las etiquetas; recuerda la preferencia en este navegador sin guardar cambios en el restaurante. No modifica ubicaciones ni registros, y no necesita SQL nuevo. Los PDF por nivel conservan las etiquetas compactas; exportar la vista actual respeta su visibilidad.


## Eliminar reservación desde el plano

Administrador y Gerente disponen de Eliminar reserva en las tarjetas del mapa completo y en las agendas por mesa/área. Abre la misma confirmación y usa v2_soft_delete, igual que el listado. No se crea un borrado definitivo ni otro flujo SQL. Después de una respuesta correcta se actualizan reservas y cotizaciones, y se libera la disponibilidad correspondiente. Un error conserva la reserva visible para reintentar; Cancelar no modifica datos. La cotización vinculada mantiene el comportamiento existente de la papelera (vuelve a Pendiente). Operador, Solo lectura y soporte no reciben permiso de eliminación.


### Todas las reservaciones y sincronización

- Debajo del mapa, Ver todas las reservaciones muestra en cada mesa todas las horas y personas del día seleccionado. Incluye las reservas que continúan del día anterior. Cambiar la hora vuelve al filtro por horario. Las canceladas permanecen en la agenda, pero no ocupan mesas.
- Todas las reservaciones en el panel de detalle también activa esta vista. Se mantiene al cambiar entre mapa completo y mesas por área. No modifica los datos, horarios ni duración de reservas guardadas.
- El PDF y la impresión conservan la vista diaria elegida, incluidos todos los niveles.
- Los cambios, vinculaciones, desvinculaciones y eliminaciones actualizan sus vistas relacionadas. La selección de un formulario sin guardar se conserva; las comprobaciones existentes evitan sobrescribir cambios concurrentes.
- Al renombrar un área vinculada, el plano conserva sus nombres previos como referencia para reconocer reservas antiguas de área completa. Los registros históricos conservan su texto original. Eliminar un área del catálogo conserva su historial y su distribución guardada; no elimina reservas, cotizaciones ni mesas.
- Esta entrega no agrega ni modifica SQL.
