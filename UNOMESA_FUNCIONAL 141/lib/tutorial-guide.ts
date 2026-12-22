import { PLANS } from "./plans";

export const TUTORIAL_GUIDE = [
{
  "tab": "settings",
  "title": "Solicitar eliminación de cuenta y datos personales",
  "titleEn": "Request account and personal data deletion",
  "text": "Configuración → Cuenta → Solicitar eliminación de cuenta. Confirme y guarde la referencia.",
  "textEn": "Settings → Account → Request account deletion. Confirm and keep the reference.",
  "details": [
    "La página pública https://www.unomesa.com/eliminar-cuenta permite preparar un correo a support@unomesa.com sin iniciar sesión. Revise el borrador y envíelo desde su aplicación de correo; abrir el botón no envía ni elimina nada.",
    "Soporte verifica la titularidad y confirma alcance, plazo y datos que deban conservarse. Indique correo registrado, restaurante, sucursales y si solicita eliminar su cuenta personal o cerrar el negocio completo. No envíe contraseñas ni códigos.",
    "Salir de una sucursal no elimina una cuenta con otras membresías. Los registros del restaurante activo no se borran automáticamente al retirar a una persona. Para cierre completo se verifica la autorización del propietario.",
    "La solicitud no cancela automáticamente una suscripción: gestione la renovación con su proveedor original. La papelera de registros (hasta 365 días) y la recuperación de sucursales (30 días) no equivalen a eliminar definitivamente una cuenta."
  ],
  "detailsEn": [
    "The public page https://www.unomesa.com/en/delete-account prepares an email to support@unomesa.com without signing in. Review the draft and send it in your email app; opening the button does not submit or delete anything.",
    "Support verifies ownership and confirms scope, timeframe and retained data. Include your registered email, restaurant, locations and whether you request personal account deletion or closure of the whole business. Do not send passwords or codes.",
    "Leaving one location does not delete an account with other memberships. Records of an active restaurant are not automatically erased when an individual leaves. Entire-business closure requires owner authorization.",
    "A request does not automatically cancel a subscription: manage renewal through the original provider. Record trash (up to 365 days) and location recovery (30 days) are not permanent account deletion."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Registro y confirmación por correo",
  "titleEn": "Registration and email confirmation",
  "text": "Después de crear su cuenta, abra el correo de UnoMesa para confirmar su dirección.",
  "textEn": "After creating your account, open the UnoMesa email to confirm your address.",
  "details": [
    "Al completar el registro aparece Revisa tu correo. Abra el enlace de confirmación y después inicie sesión. La contraseña no queda escrita en la pantalla de ingreso.",
    "Si no llega, abra ¿No recibiste el correo?, revise spam y promociones y use Reenviar confirmación cuando termine la cuenta regresiva. Volver al inicio de sesión está debajo.",
    "Un aviso de intento en proceso no confirma el envío de un correo. Espere la cuenta regresiva y reintente. Los reintentos conservan el registro pendiente; no duplican cuentas ni reinician pruebas. Si sigue fallando, contacte a support@unomesa.com."
  ],
  "detailsEn": [
    "After registering, Check your email appears. Open the confirmation link, then sign in. The password is cleared from the sign-in screen.",
    "If it does not arrive, open Did not receive the email?, check spam and promotions, and use Resend confirmation after the countdown. Back to sign in is below.",
    "A processing notice does not confirm that email was sent. Wait for the countdown and retry. Retries preserve the pending registration without duplicate accounts or restarted trials. Contact support@unomesa.com if it continues."
  ],
  "adminOnly": false
},
{
  "tab":"settings",
  "title":"Sucursales permitidas al invitar o editar usuarios",
  "titleEn":"Allowed locations when inviting or editing users",
  "text":"Configuración → Usuarios y accesos → Invitar usuario o Editar → Sucursales permitidas.",
  "textEn":"Settings → Users and access → Invite user or Edit → Allowed locations.",
  "details":[
    "Al invitar, la sucursal actual aparece seleccionada. El administrador principal marca las sucursales autorizadas y elige Administrador, Gerente, Operación o Solo lectura en cada una. Busque por nombre; las selecciones se conservan al buscar o pasar de página.",
    "Un administrador local solo gestiona su propia sucursal. Un usuario con una sucursal entra directamente; con varias puede cambiar entre sus accesos activos desde el nombre del restaurante. Cambiar de sucursal no exige ser administrador: exige acceso asignado a ese local.",
    "Antes de crear la contraseña, el enlace muestra la empresa, las sucursales y sus roles. El administrador puede reenviar el enlace si está pendiente. Si la persona ya es un miembro activo de esta empresa, se agregan los nuevos accesos y usa su cuenta existente sin otra contraseña ni otro correo.",
    "En Editar, marque para asignar, cambie el rol o desmarque para retirar acceso a esa sucursal. Las sucursales que no modifica conservan sus permisos. Para retirar el último acceso, cierre la edición y use Eliminar en la lista. Eliminar o Desactivar desde la lista afecta solo a la sucursal actual. Los datos de clientes, reservas y cotizaciones se conservan.",
    "Cada sucursal aplica su límite de usuarios. No se asignan accesos a una sucursal archivada o sin acceso de escritura; primero debe reactivarla. Los permisos del administrador principal se cambian mediante Transferir administración. Los cambios del equipo se verifican antes de guardarse; si otro administrador editó los mismos permisos, vuelva a abrir la edición."
  ],
  "detailsEn":[
    "When inviting, the current location is selected. The primary administrator checks permitted locations and chooses Administrator, Manager, Operations or Read only for each. Search by name; selections persist across search and pages.",
    "A local administrator only manages their own location. A user assigned one location enters it directly; users assigned several can switch between active memberships from the restaurant name. Switching does not require an administrator role, but assigned access to the location.",
    "Before setting a password, the invitation link shows the company, locations and roles. Administrators can resend pending invitations. Existing active company members receive the new permissions and use their existing account without a new password or email.",
    "In Edit, check to assign, change a role or uncheck to remove access to that location. Untouched locations retain their permissions. To remove the last location, close the editor and use Delete in the list. Delete or Deactivate from the list affects only the current location. Customer, reservation and quote records are preserved.",
    "Each location applies its user limit. Archived or read-only locations cannot receive new assignments; reactivate them first. Use Transfer administration to change the primary owner's privileges. Permissions are validated before saving; reopen the editor if another administrator changed the same access."
  ],
  "adminOnly":true
},
{
  "tab": "settings",
  "title": "Multisucursal: una empresa, varios restaurantes",
  "titleEn": "Multiple locations under one business",
  "text": "Cambie de sucursal, copie una configuración inicial y asigne el equipo de cada local.",
  "textEn": "Switch locations, copy an initial setup and assign each location’s team.",
  "details": [
    "Pulse el nombre del restaurante en la parte superior para abrir Sus sucursales. Busque por nombre; se muestran 25 por página. La selección se recuerda en ese dispositivo. Solo verá las sucursales donde tiene acceso activo.",
    "El propietario de la cuenta principal abre Gestionar paquete. Advanced mensual cuesta US$55 para 1 sucursal y, desde 2, US$45 por sucursal antes de impuestos en la web: 2 = US$90; 85 = US$3,825. En las apps, la tienda muestra los paquetes disponibles y su precio final. La capacidad se activa al verificar el pago; no se reinicia la prueba.",
    "Pulse Nueva sucursal, escriba el nombre y elija Empezar vacía o Copiar de otra sucursal. Antes de crear, busque el origen y seleccione formularios, menús/productos, salones, plano/mesas o clientes. Seleccionar todo incluye clientes. El plano requiere sus salones. La copia continúa en segundo plano sin recargar la pantalla. Editar nombre actualiza la sucursal existente, sin crear otra.",
    "Las copias son independientes. Reservas, cotizaciones, pagos, empleados, archivos de menús públicos y enlaces públicos no se copian. Revise la configuración de la nueva sucursal antes de usarla; cada página pública se configura y publica por separado.",
    "Abra la sucursal → Configuración → Usuarios y accesos. El propietario principal puede asignar por correo a una persona que ya pertenece a su empresa, con un rol distinto en cada sucursal. Cada local admite hasta 15 usuarios de Advanced. Copiar un local no concede acceso a todo el equipo.",
    "Archivar conserva los registros y deja la sucursal en consulta. Archivar no reduce automáticamente el cobro: archive primero y después cambie la cantidad del paquete con el proveedor original. Restaurar requiere capacidad disponible. Una sucursal archivada muestra Eliminar: pasa a Papelera durante 30 días. Solo el propietario principal puede eliminarla o recuperarla. Recuperar la devuelve a Archivadas con sus datos y sin ocupar un cupo; Reactivar requiere capacidad. Al vencer el plazo comienza la eliminación definitiva por lotes. Las archivadas sin eliminar permanecen guardadas. La principal no se archiva ni elimina; transferir la propiedad se realiza desde la principal y afecta a toda la empresa."
  ],
  "detailsEn": [
    "Tap the restaurant name at the top to open Your locations. Search by name; results show 25 per page. This device remembers your selection. Only locations with your active membership are visible.",
    "The principal owner opens Manage package. On the web Advanced monthly is US$55 for 1 location, or US$45 each from 2, before taxes: 2 = US$90; 85 = US$3,825. Apps display available store packages and their final price. Capacity activates after verified payment; the trial never restarts.",
    "Tap New location, enter its name and choose Start empty or Copy another location. Before creating, search for the source and choose forms, quote menus/products, rooms, floor plan/tables or customers. Select all includes customers. Copying the map also copies its rooms. Setup continues in the background without reloading the screen. Edit name updates the existing location without creating another.",
    "Copies are independent. Bookings, quotes, payments, employees, public-menu files and public links are not copied. Review each new location before using it; configure and publish its public page separately.",
    "Open the location → Settings → Users and access. The principal owner can assign an existing company member by email with a separate role per location. Advanced supports up to 15 users per location. Copying a location does not give the entire team access.",
    "Archiving keeps records read-only. Archiving does not automatically reduce charges: archive first, then change the package through the original provider. Restoring requires an available slot. An archived location shows Delete: it moves to Trash for 30 days. Only the principal owner can delete or recover it. Recovery returns it to Archived with its records and no capacity requirement; Reactivate requires an available slot. After the deadline, permanent deletion runs in batches. Archived-only locations remain saved. The principal location cannot be archived or deleted; ownership transfers from the principal apply to the entire business."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Una suscripción en web, Apple y Google Play",
  "titleEn": "One subscription across web, Apple and Google Play",
  "text": "Un restaurante tiene un solo proveedor de cobro. Su equipo puede usar el plan desde sus dispositivos.",
  "textEn": "Each restaurant has one billing provider. Its team can use the plan across devices.",
  "details": [
    "Para una primera compra, el propietario abre Configuración → Suscripción y elige un plan. En la web confirma el pago con Lemon Squeezy, en iPhone o iPad con Apple App Store y en Android con Google Play. El proveedor muestra el precio y el período antes de confirmar.",
    "Al verificarse una compra comercial, el restaurante pasa de Prueba gratuita al plan contratado. Ingrese con su cuenta de UnoMesa y seleccione el mismo restaurante en los demás dispositivos para usar las funciones incluidas.",
    "En Contratada en o Suscripción anterior puede ver el origen. Los cambios de plan, la cancelación y la recontratación se hacen con ese proveedor, incluso después del vencimiento. Por ejemplo, quien pagó en la web vuelve a la web de UnoMesa aunque ahora use un iPhone.",
    "Una cuenta de la tienda y una cuenta de UnoMesa pueden usar correos distintos. La compra corresponde al restaurante al que se vinculó. Si se indica que pertenece a otro restaurante, revise cuál está abierto y la cuenta de compras de la tienda antes de reintentar.",
    "Una compra que aparece como Compra de prueba en TestFlight es de sandbox. El acceso de prueba se verifica para la sesión del propietario y su período puede ser mucho más corto que el de un plan comercial. Consulte la fecha y hora que muestra la pantalla para esa compra."
  ],
  "detailsEn": [
    "For a first purchase, the owner opens Settings → Subscription and chooses a plan. Confirm with Lemon Squeezy on the web, the Apple App Store on iPhone or iPad, or Google Play on Android. The provider shows the price and billing period before confirmation.",
    "Once a commercial purchase is verified, the restaurant moves from Free trial to its purchased plan. On other devices, sign in to UnoMesa and select the same restaurant to use the included features.",
    "Purchased through or Previous subscription identifies the provider. Use that provider to change plans, cancel or subscribe again, even after expiry. For example, someone who paid on the web returns to the UnoMesa website even when using an iPhone.",
    "Your store account and UnoMesa login can use different email addresses. The purchase belongs to the restaurant it was linked to. If it appears linked elsewhere, check the selected restaurant and store purchase account before retrying.",
    "A TestFlight transaction labeled Sandbox purchase uses the test environment. Test access is verified for the owner’s session and its period may be much shorter than a commercial plan. Check the displayed end date and time for that purchase."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Descripción y prueba de WhatsApp",
  "titleEn": "Description and WhatsApp test",
  "text": "Presente el restaurante y compruebe el número de contacto antes de publicar.",
  "textEn": "Introduce the restaurant and check the contact number before publishing.",
  "details": [
    "Escriba 2 o 3 frases sobre especialidad, ubicación y celebraciones que atiende. Ejemplo: Restaurante de carnes y mariscos en Ciudad de Guatemala. Conozca nuestros menús y salones y solicite una cotización para su próximo evento. Reemplace los datos por los de su restaurante.",
    "En Contacto, active WhatsApp e ingrese su número con código de país: +502 Guatemala, +52 México o +1 Estados Unidos. UnoMesa genera automáticamente un enlace api.whatsapp.com/send?phone= con el número, sin mensaje preescrito. Pulse Probar WhatsApp y luego guarde los cambios. Probar abre WhatsApp; no envía mensajes ni comprueba si la cuenta existe.",
    "En la web se abre otra pestaña; en las apps el sistema maneja el enlace. Copiar enlace permite compartirlo. Los enlaces guardados antes de este cambio siguen activos; escribir un nuevo número los reemplaza solo al guardar. No necesita copiar ni construir una dirección web para configurar WhatsApp."
  ],
  "detailsEn": [
    "Write 2 or 3 sentences about cuisine, location and occasions you host. Example: A steak and seafood restaurant in Guatemala City. Explore our menus and spaces and request a quote for your next event. Replace the details with your own restaurant information.",
    "Under Contact, enable WhatsApp and enter your number with country code: +502 Guatemala, +52 Mexico or +1 United States. UnoMesa generates an api.whatsapp.com/send?phone= link automatically, without a prefilled message. Select Test WhatsApp, then save. Testing opens WhatsApp; it does not send messages or verify the account exists.",
    "The web opens a new tab; native apps delegate to the system. Use Copy link to share it. Previously saved links stay active; entering a new number replaces them only after saving. You do not need to build or paste a web address to configure WhatsApp."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Página pública, menús y buzón",
  "titleEn": "Public page, menus and inbox",
  "text": "Publique un enlace de su restaurante para mostrar menús y recibir solicitudes de eventos.",
  "textEn": "Publish your restaurant’s link to show menus and receive event requests.",
  "details": [
    "Administrador: abra Configuración → Página pública. Complete los tres pasos: Contenido, Contacto y Publicar. En teléfono, abra Más para llegar a Configuración. La página es opcional y empieza desactivada.",
    "En Contenido, agregue nombre, descripción, dirección y fotos. El logo se toma de Configuración → General; cámbielo o quítelo allí, sin volver a subirlo. Puede copiar menús y salones de los catálogos o crear su carta digital por categorías. Revise la copia: sus precios públicos son independientes y no cambian cotizaciones guardadas ni precios internos.",
    "En Contacto, active WhatsApp escribiendo su número con código de país, correo o teléfono. Pruebe el enlace. El visitante elige entre los canales que habilitó; no necesita tener WhatsApp si ofrece correo o llamada.",
    "En Publicar, elija su enlace, revise la vista previa, active Habilitar página pública y guarde. Un aviso flotante confirma que los cambios se guardaron correctamente. Comparta el enlace o descargue el QR. Una solicitud de cotización llega al Buzón de solicitudes; no confirma una reserva ni cobra anticipos."
  ],
  "detailsEn": [
    "Administrator: open Settings → Public page. Complete the three steps: Content, Contact and Publish. On a phone, open More to reach Settings. The page is optional and starts disabled.",
    "Under Content, add a name, description, address and photos. The logo comes from Settings → General; change or remove it there without uploading it again. Copy selected menus and spaces from your catalogs or create a digital menu by category. Review the copy: public prices are independent and do not change saved quotes or internal prices.",
    "Under Contact, enable WhatsApp by entering its international phone number, email or phone. Test the link. Visitors choose among your enabled channels; they do not need WhatsApp if you offer email or phone.",
    "Under Publish, choose your link, preview the page, enable it and save. Share the link or download the QR. An event quote request goes to Request inbox; it does not confirm a booking or charge a deposit."
  ],
  "adminOnly": false
},
{
  "tab": "inbox",
  "title": "Buzón: atender solicitudes y crear cotizaciones",
  "titleEn": "Inbox: handle requests and create quotes",
  "text": "Revise cada solicitud y continúe la conversación por el medio preferido del cliente.",
  "textEn": "Review each request and continue through the customer’s preferred contact method.",
  "details": [
    "Abra Buzón de solicitudes en el menú; en teléfono, toque Buzón en la barra inferior. Consulte Nueva, En atención, Cotizada, Archivada o Todas. Se muestran 25 solicitudes por página. En la app, toque la tarjeta para ver datos y acciones.",
    "El formulario público de cotización solicita nombre, fecha, hora local del restaurante, personas, menú o asesoría, teléfono, correo y contacto preferido; salón y detalles son opcionales. El aviso de nuevas solicitudes permanece hasta marcarlas en atención, cotizadas o archivadas. Se revisa cada 30 segundos mientras UnoMesa está visible. La alerta sonora se repite hasta atender todas las solicitudes nuevas. Configuración → General → Alertas de solicitudes permite activar o desactivar sonido, ajustar volumen y repetir cada 5, 10, 20 o 30 segundos. Use Probar sonido en esa sección para escuchar dos tonos en este dispositivo, incluso sin solicitudes nuevas. Si no suena, el mensaje distingue un bloqueo del navegador de un error de reproducción. Compruebe también volumen, modo silencio y salida de audio. Toque Activar sonido en el aviso si el navegador lo requiere. Respeta el volumen del dispositivo; no es una notificación push y puede pausarse con la app en segundo plano o cerrada. Abrir el buzón no marca una solicitud atendida. El teléfono propone el prefijo según el país detectado del visitante; puede cambiarlo desde el selector.",
    "Si tiene permiso operativo, pulse Crear cotización. El formulario interno se completa con la solicitud; revise precios, cantidades, menú, fecha y área antes de guardar. Se usan los precios vigentes del catálogo interno cuando corresponde. Guardar vincula la cotización; un reintento no crea otra. La reserva se crea después mediante la conversión habitual, cuando usted la confirma.",
    "Abrir WhatsApp, Escribir correo o Llamar abre el programa correspondiente; usted envía el mensaje. Para enviar la propuesta, abra Ver cotización, descargue el PDF y adjúntelo en su conversación o correo. UnoMesa no registra conversaciones ni envía mensajes automáticamente. Solo lectura puede consultar, pero no cambiar estados ni crear cotizaciones.",
    "Ver menú permite elegir entre sus PDF por nombre y abre un libro: dos páginas cuando hay espacio, una en celular. Use flechas, deslice o amplíe con los controles. Ajustar muestra la página completa; Cambiar menú permite elegir otro sin salir del visor. Un error de carga ofrece Reintentar; Abrir archivo conserva el acceso al visor del dispositivo. Si no hay PDF, muestra la carta digital publicada. Consultas y Solicitar reserva abren el canal habilitado o permiten elegirlo; no crean registros en el buzón. El restaurante acuerda los detalles con el cliente y registra la reserva manualmente. Solo el formulario de cotización entra al buzón."
  ],
  "detailsEn": [
    "Open Request inbox from the menu; on a phone, tap Inbox in the bottom bar. Filter New, In progress, Quoted, Archived or All. Each page shows 25 requests. In the app, tap a card for details and actions.",
    "The public quote form asks for name, date, restaurant local time, guests, menu or advice, phone, email and preferred contact; space and details are optional. The new-request notice stays until requests are marked in progress, quoted or archived. It refreshes every 30 seconds while UnoMesa is visible. Sound repeats until all new requests are handled. Settings → General → Request alerts controls sound, volume and repetition every 5, 10, 20 or 30 seconds. Use Test sound there to play two tones on this device even without new requests. If it is inaudible, the message distinguishes browser blocking from a playback error. Also check device volume, silent mode and audio output. Tap Activate sound in the notice if required by your browser. Device volume applies; this is not a push notification and may pause when the app is backgrounded or closed. Opening the inbox does not mark a request handled. The phone field suggests the detected visitor country calling code, which can be changed from its selector.",
    "With operating permission, select Create quote. The request fills the internal form; review prices, quantities, menu, date and space before saving. Current internal catalog prices are used when applicable. Saving links the quote; retrying does not create another one. Create the booking later using the existing conversion flow after you confirm it.",
    "Open WhatsApp, Write email or Call opens the corresponding app; you send the message. To send the proposal, open View quote, download its PDF and attach it to your conversation or email. UnoMesa does not record conversations or send automatically. Read-only users can view but cannot change states or create quotes.",
    "View menu lets visitors choose a named PDF and opens a book: two pages when space permits, one on phones. Use arrows, swipe or zoom with the controls. Fit shows the complete page; Change menu selects another without leaving the viewer. A load error offers Retry; Open file retains access to the device viewer. Without a PDF it shows the published digital menu. Questions and reservation requests open an enabled contact channel or let the visitor choose; they do not create inbox records. The restaurant agrees on details with the customer and records the booking manually. Only the quote form enters the inbox."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Menú digital, fotos y PDF públicos",
  "titleEn": "Digital menu, photos and public PDFs",
  "text": "Reutilice su catálogo y publique solo los archivos destinados a visitantes.",
  "textEn": "Reuse your catalog and publish only files intended for visitors.",
  "details": [
    "En Configuración → Página pública → Contenido, use las listas de menús y salones: busque, marque varias casillas o pulse Seleccionar todos. Deseleccionar lista retira esas copias de la página al guardar; no borra el catálogo interno. También puede agregar elementos manualmente. Puede organizar una carta digital por categorías y subir fotos de sus espacios. Las copias públicas se revisan por separado cuando cambie el catálogo interno. Los seleccionados permanecen en la misma lista, sin repetirse debajo. Pulse Editar detalles en la fila para cambiar nombre público, descripción, precio o foto. Los elementos manuales también se editan en esa lista.",
    "Puede publicar hasta 5 PDF: pulse Agregar otro menú PDF y escriba un nombre claro, como Menú principal o Menú de eventos. Los archivos no se repiten debajo de la carta; se consultan desde Ver menú. El límite es 3 MB por archivo y 20 MB / 30 archivos almacenados por restaurante. Para fotos se admite PNG, JPEG o WebP. Los PDF se abren con un enlace /menus/ del dominio de UnoMesa y un nombre legible, también los ya subidos. Solo se descargan cuando el visitante los abre; no se cargan todos al entrar al sistema. El botón principal Ver menú muestra el PDF en el visor integrado; con varios PDF, primero permite elegir. Sin PDF conserva el acceso a la carta digital. Después de subir o agregar un PDF, guarde los cambios: la vista previa usa el borrador y el enlace público muestra lo guardado.",
    "Los PDF e imágenes de esta sección son públicos: no suba documentos privados. Para borrar un archivo, quite sus referencias de la página, guarde y elimínelo en Archivos almacenados. Desactivar la página no elimina los archivos ni revoca las copias que alguien ya descargó.",
    "En cada salón seleccionado, indique Capacidad máxima (personas). La página muestra ese número y el selector del formulario también lo indica. No se calcula a partir de las mesas ni cambia las reservas; si falta, se muestra Capacidad por confirmar."
  ],
  "detailsEn": [
    "In Settings → Public page → Content, search and tick several menu or space checkboxes, or select Select all. Deselect list removes public copies after saving, without deleting the internal catalog. You can also add items manually. Organize a digital menu by category and upload space photos. Review public copies separately when the internal catalog changes. Selected items remain in the same list without repeating below. Select Edit details in the row to change the public name, description, price or photo. Manual items are edited in this same list.",
    "You can publish up to 5 PDFs: select Add another PDF menu and enter a clear name such as Main menu or Event menu. Files are not repeated below the catalog; visitors open them through View menu. Limits are 3 MB per file and 20 MB / 30 stored files per restaurant. Photos support PNG, JPEG or WebP. PDFs open under UnoMesa’s /menus/ address with a readable filename, including existing uploads. They download only when visitors open them; they are not all loaded when opening the system. The main View menu button shows the PDF in the built-in viewer; multiple PDFs offer a choice first. Without a PDF it retains access to the digital menu. Save changes after uploading or adding a PDF: preview uses the draft and the public link shows saved content.",
    "PDFs and images in this section are public: never upload private documents. To delete a file, remove its page references, save, then delete it under Stored files. Disabling the page does not delete files or revoke copies already downloaded.",
    "For each selected space, enter Maximum capacity (guests). The public page and quote form space selector show that number. It is not inferred from tables and does not change bookings; if missing, Capacity to be confirmed appears."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Enlace personalizado, QR y datos de cada restaurante",
  "titleEn": "Restaurant link, QR and separate data",
  "text": "Cada restaurante administra su página y su propio buzón.",
  "textEn": "Each restaurant manages its own page and inbox.",
  "details": [
    "En Configuración → Página pública → Publicar, elija un nombre disponible para su enlace. El formato es https://www.unomesa.com/r/nombre-restaurante; es un ejemplo, no la confirmación de que ese enlace esté publicado. Otro restaurante no puede usar el mismo nombre.",
    "Después de guardar y publicar, copie el enlace a sus perfiles sociales o descargue el QR para compartir el menú y formulario. Si cambia el nombre, los enlaces anteriores siguen apuntando a su página. Desactivar la página oculta su contenido y bloquea solicitudes nuevas.",
    "La administración y las solicitudes se separan por restaurante y permisos. La página pública solo muestra lo que decide publicar; no revela clientes, cotizaciones ni reservaciones internas. Los archivos publicados sí pueden abrirse con su enlace.",
    "Compartir o publicar un enlace no garantiza aparecer primero en Google ni ser indexado de inmediato. Las páginas públicas de UnoMesa sobre gestión de eventos explican el software; no sustituyen el enlace particular de su restaurante ni constituyen una campaña de publicidad automática."
  ],
  "detailsEn": [
    "In Settings → Public page → Publish, choose an available name for your link. The format is https://www.unomesa.com/r/restaurant-name; this is an example, not confirmation that a page is published. Another restaurant cannot use the same name.",
    "After saving and publishing, copy the link to social profiles or download the QR to share your menu and form. If you rename it, earlier links still point to your page. Disabling the page hides its content and blocks new requests.",
    "Management and requests are separated by restaurant and permissions. The public page shows only what you publish; it does not expose internal customers, quotes or bookings. Published files can be opened through their links.",
    "Sharing or publishing a link does not guarantee first place in Google or immediate indexing. UnoMesa’s public event-management pages describe the software; they do not replace your restaurant’s own link or run automatic advertising campaigns."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Actualizar pagos y volver a contratar un plan",
  "titleEn": "Refresh billing and subscribe again",
  "text": "Cuando el plan vence, se vuelve a contratar con el proveedor original. Estos pasos detallan el caso de la web con Lemon Squeezy.",
  "textEn": "After expiry, subscribe again with the original provider. These steps cover web subscriptions billed by Lemon Squeezy.",
  "details": [
    "Propietario: abra Configuración → Suscripción → Actualizar estado. Se consulta Lemon Squeezy desde el servidor y se verifican la suscripción, los comprobantes y su vínculo con el restaurante. Solo al sincronizar el resultado aparece Estado actualizado y verificado con Lemon Squeezy. No cobra ni cambia el plan elegido.",
    "Si la consulta falla, aparece un error y no se anuncia una actualización exitosa. Las cuentas exentas conservan su exención. Si todavía no hay una suscripción de pago vinculada, se indica claramente; si acaba de pagar, espere la confirmación y no pague otra vez. Otros usuarios solo actualizan su vista local: la verificación del proveedor corresponde al propietario.",
    "Si la suscripción anterior ya finalizó en Lemon Squeezy, elija un plan mensual o anual y pulse Pagar ahora. Se abre una compra nueva en la misma cuenta; conserva los datos del restaurante y no obtiene otra prueba gratuita. No necesita entrar al portal para contratar de nuevo una suscripción finalizada.",
    "Si canceló la renovación pero conserva tiempo pagado, Reactivar plan actual permite restaurar la renovación, previa confirmación. Si hay un pago pendiente, la suscripción está pausada o el proveedor todavía la mantiene vigente, use Gestionar suscripción para revisar esa misma suscripción y evitar una segunda.",
    "Un pago reembolsado no demuestra por sí solo que la suscripción del proveedor haya terminado. Actualizar estado comprueba ambas cosas. No restaura acceso pagado por un comprobante totalmente reembolsado ni habilita una compra duplicada mientras siga vigente la anterior.",
    "Si en Suscripción figura Apple App Store o Google Play, vuelva a esa tienda para reactivar o volver a suscribirse. Desde otro dispositivo puede consultar el origen sin contratar un segundo plan."
  ],
  "detailsEn": [
    "Owner: open Settings → Subscription → Refresh status. The server checks Lemon Squeezy and verifies the subscription, payment records and restaurant binding. Status updated and verified with Lemon Squeezy appears only after synchronization succeeds. Refreshing does not charge or change the chosen plan.",
    "If the check fails, an error appears without claiming success. Exempt accounts retain their exemption. If no paid subscription is linked yet, this is stated clearly; after a recent payment, wait for confirmation and do not pay again. Other users refresh their local view only; provider verification belongs to the owner.",
    "If the previous subscription has ended in Lemon Squeezy, choose a monthly or annual plan and select Pay now. A new purchase opens for the same account, keeping restaurant data without granting another free trial. You do not need the portal to buy again after a subscription ends.",
    "If renewal was canceled but paid time remains, Reactivate current plan restores renewal after confirmation. If payment is pending, the subscription is paused or the provider still keeps it live, use Manage subscription to resolve the existing subscription without creating a second one.",
    "A refunded payment alone does not prove the provider subscription has ended. Refresh status checks both. It never restores paid access from a fully refunded payment or permits a duplicate purchase while the old subscription is still live.",
    "If Subscription identifies the Apple App Store or Google Play, return to that store to reactivate or subscribe again. You can check the provider from another device without buying a second plan."
  ],
  "adminOnly": false
},

{
  "tab": "settings",
  "title": "Volver a UnoMesa después de pagar o gestionar un plan",
  "titleEn": "Return to UnoMesa after payment or subscription management",
  "text": "Al regresar de la compra, compruebe el plan, el proveedor y la vigencia en Suscripción.",
  "textEn": "After returning from payment, check the plan, provider and period under Subscription.",
  "details": [
    "Si pagó en la web con Lemon Squeezy, vuelva a la pestaña de UnoMesa. Si usó iOS o Android, regrese a UnoMesa después de la confirmación de la tienda. Abra Configuración → Suscripción en el restaurante de la compra.",
    "Si pagó y aún aparece pendiente, pulse Actualizar estado en la web. En la app use Verificar compra o Reintentar acceso si aparece en pantalla. Puede repetir la verificación sin otro cobro. Si persiste, indique a Soporte el mensaje y la hora del intento.",
    "Cerrar la ventana de compra no confirma ni cancela por sí solo el pago. Una vez verificada una primera compra, debe aparecer el plan activo y podrá entrar a los módulos que incluye. En una cuenta exenta se mantiene el acceso sin vencimiento."
  ],
  "detailsEn": [
    "If you paid on the web with Lemon Squeezy, return to the UnoMesa tab. On iOS or Android, return to UnoMesa after the store confirmation. Open Settings → Subscription in the restaurant where you purchased.",
    "If you paid and the plan is pending, select Refresh status on the web. In the app, use Check purchase or Retry access if shown. You can retry verification without paying again. If it persists, give Support the message and time of the attempt.",
    "Closing the checkout window alone does not confirm or cancel a payment. Once a first purchase is verified, the active plan should appear and you can enter its modules. Exempt accounts retain their access without expiry."
  ],
  "adminOnly": false
},

{"tab": "quotes", "title": "Pendientes y recordatorios del evento", "titleEn": "Event pending items and reminders", "text": "Escriba lo que falta por confirmar; aparece en Recordatorios, arriba de Cotizaciones.", "textEn": "Write what needs confirming; it appears under Reminders at the top of Quotes.", "details": ["1. Abra Pendientes en una cotización o reserva guardada. Escriba, por ejemplo, Falta confirmar menú y pulse Agregar pendiente. Solo el texto es obligatorio; no se crean listas automáticas.", "2. Recordatorios aparece directamente arriba de Cotizaciones en web y app, con texto, cotización, cliente y fecha. Modificar abre la edición de la cotización vinculada; tocar el número abre su documento. Para cambiar el texto del pendiente, abra Pendientes en la cotización y pulse Modificar junto al texto. Editar la cotización no quita el aviso. Muestra cinco recordatorios por página y conserva los demás en las siguientes páginas, solo mientras la fecha del evento no haya pasado. Al día siguiente se oculta automáticamente; el pendiente se conserva dentro del evento. Si cambia la fecha a hoy o al futuro, vuelve a aparecer. Se usa la fecha local del dispositivo y se actualiza al abrir, volver a la app o en la revisión visible cada 30 segundos.", "3. Quitar retira el aviso para todo el equipo. Conserva el registro en Quitados y resueltos, donde Volver a mostrar lo reactiva. No cambia ni elimina la cotización, reservación, importe o anticipo. Los detalles anteriores se conservan al modificar el texto.", "Cotizaciones y reservas vinculadas comparten sus pendientes. No se copian al convertir. Las notas siguen siendo internas. No hay popup automático, sonido, envío de mensajes ni cobros. La conversación con el cliente continúa por WhatsApp.", "El cambio se refleja al guardarlo en esta pantalla y otras pestañas del mismo navegador. Otros dispositivos actualizan al volver al módulo, refrescar o durante la revisión cada 30 segundos mientras está visible y conectado. Un borrador abierto se conserva y se avisa si otra persona cambió el mismo pendiente. Los roles de lectura consultan; editar o quitar requiere permiso.", "Se usa el servicio de seguimiento ya existente (SQL 49). SQL 50 agrega la lectura que oculta recordatorios de fechas pasadas; no borra registros ni modifica SQL 49. Si ese servicio nunca se instaló, muestra que no está habilitado; no guarda pendientes solo en el dispositivo."], "detailsEn": ["1. Open Pending items on a saved quote or reservation. Write, for example, Confirm menu and select Add pending item. Only the text is required; no automatic checklist is created.", "2. Reminders appears directly at the top of Quotes on web and app, showing the text, quote, customer and date. Edit opens the linked quote editor; tapping the quote number opens its document. To change a pending item’s text, open Pending items on the quote and select Edit beside the text. Editing the quote does not dismiss its reminder. Five reminders appear per page, with the rest on subsequent pages, only while the event date has not passed. It disappears the next day; the pending item remains in the event history. Moving the event to today or a future date shows it again. Uses the device local date and refreshes on opening, returning to the app or the visible 30-second check.", "3. Dismiss removes the reminder for the whole team. The record remains in Dismissed and completed; Show again restores it. This does not modify or delete the quote, reservation, amount or deposit. Earlier details survive text edits.", "Linked quotes and reservations share pending items without copying them on conversion. Notes remain private. There is no automatic popup, sound, message sending or charging. Customer conversations can continue on WhatsApp.", "Changes refresh this screen and other tabs in the same browser after saving. Other devices refresh when returning, manually refreshing or during the 30-second check while visible and online. Open drafts survive refreshes; concurrent edits require review. Read-only roles can view; editing and dismissing require permission.", "Uses the existing follow-up service (SQL 49). SQL 50 adds a reader that hides past-event reminders; it does not delete records or change SQL 49. If the service was never installed, an unavailable message appears; tasks are not saved only on the device."], "adminOnly": false},
{"tab": null, "title": "Usar UnoMesa en la app", "titleEn": "Using UnoMesa in the app", "text": "Toque un registro para ver sus datos y acciones; las herramientas aparecen cuando las necesita.", "textEn": "Tap a record to view its details and actions; tools appear when needed.", "details": ["Para actualizar un módulo, vaya al inicio y deslice hacia abajo hasta ver Suelta para actualizar. En el plano hágalo sobre el encabezado; arrastrar el mapa conserva el movimiento y zoom. El círculo dura mientras se consultan los datos. Con un formulario o cambios sin guardar, el gesto se desactiva para conservarlos. Al abrir la app aparece el logo desde el inicio. Cuando terminan las comprobaciones y la carga inicial, se retira con un movimiento y brillo suaves. Reducir movimiento usa una transición discreta. Al entrar a un módulo, un círculo indica la carga hasta que sus datos iniciales y su distribución están listos; las actualizaciones posteriores conservan los formularios y filtros abiertos. La contraseña, la verificación en dos pasos y la revocación del acceso mantienen sus comprobaciones.", "Ingrese por correo, con Google o con Continuar con Apple cuando esa opción esté disponible. Para ingresar con correo, escríbalo y pulse Siguiente; después introduzca su contraseña y pulse Entrar. Atrás permite cambiar el correo. Crear cuenta está al pie. En iOS, Google abre una ventana segura para elegir su cuenta y termina el ingreso en la misma pantalla de la app. Cancelar permite volver a intentar. El registro por correo tiene dos pasos cortos. Las cuentas nuevas reciben una única prueba de Advanced por 10 días; el aviso Prueba gratuita muestra lo que queda y Elegir plan permite activar una suscripción. Volver a registrarse no reinicia la prueba. Las cuentas exentas conservan su condición.", "El mapa completo abre primero. Toque una mesa para reservar o consultar su agenda: los detalles salen desde abajo en teléfono y a la derecha en tablet, dejando espacio al mapa. Amplíe o reduzca el panel con su botón o arrastrando el encabezado; X lo cierra. Dentro de la agenda, toque una reserva para desplegar sus datos y acciones. Editar reserva y Más, con cotización y eliminar, aparecen según permisos. Listado queda visible para volver a las reservaciones. La fecha tiene flechas para cambiar de día; tocarla abre filtros; los tres puntos permiten cambiar vista, imprimir/PDF y editar el plano. Dos dedos acercan o recorren el mapa hasta 12×, también en la web. Al tocar una mesa o una reserva, el mapa centra su ubicación sin reducir el lienzo. Los nombres quedan junto a las áreas; el selector Área muestra sus nombres completos. En Mapa completo, Ver agenda del salón aparece para el área que seleccione; no se elige el primer salón automáticamente. Al cambiar de nivel o ver todas las reservaciones se limpia esa selección. En los tres puntos del plano, Ocultar nombres de áreas despeja los títulos y Mostrar nombres de áreas los recupera. La elección se recuerda en este dispositivo y no borra nombres guardados. Ajustar aparece al ampliar. Elegir mesas conserva la selección; Guardar asignación confirma los cambios.", "En Reservaciones, Cotizaciones, Clientes y Usuarios, toque la tarjeta para consultar datos y abrir las acciones disponibles. Cerrar vuelve a la lista en su lugar. El botón + crea un registro. Los paneles se cierran con X, tocando fuera o deslizando su encabezado; cerrar un panel de opciones no guarda cambios ni limpia sus campos.", "En el listado de Reservaciones, cambie el día con la fecha visible, las flechas o Hoy. Fecha y filtros permite seleccionar rangos o todas las fechas. Opciones reúne importar, descargar, imprimir y seleccionar varios registros según permisos. Seleccionar activa las casillas; Terminar vuelve a las tarjetas normales. Los avisos de cotizaciones se abren desde su contador.", "En el teléfono, Configuración abre la lista de secciones disponibles para su cuenta. Elija una y toque Todas las configuraciones para volver a la lista. Los grupos desplegables conservan su borrador al cerrarlos. Guardar cambios aparece cuando hay cambios pendientes. Cambiar de sección mantiene la confirmación para descartar cambios.", "En Horarios, deslice a la izquierda sobre la cabecera o pulse Asignar turnos para abrir el panel desde la derecha; toque una casilla para editar ese empleado y fecha. Opciones de horarios reúne asignar, copiar y generar; imprimir o descargar tiene su propio panel. En Reportes, el selector reúne filtros y exportación, y tocar una fila muestra todas sus columnas.", "En teléfono, Reservas, Cotizaciones, Buzón y Más están abajo; en tablet grande pasan a la izquierda. Más abre todas las opciones del menú. También puede deslizar un dedo hacia la derecha sobre el contenido libre; deslizar a la izquierda dentro del menú lo cierra. Los gestos del plano, los formularios y las listas horizontales mantienen su función. El botón X o tocar fuera también cierra el menú, sin mover la página. Los formularios se abren desde abajo y mantienen la confirmación de cambios pendientes. Google regresa al modo app. La verificación de seguridad normalmente ocurre en segundo plano; si el proveedor exige interacción, se muestra para completar el acceso.", "App y web comparten cuenta, permisos y datos. La sesión se recuerda hasta 30 días sin actividad, sujeta al servicio; cerrar sesión, revocar el dispositivo o caducar el acceso exige ingresar otra vez. No se guarda la contraseña ni se opera sin conexión."], "detailsEn": ["To refresh a module, scroll to the top and pull down until Release to refresh appears. In the floor plan, pull from its heading; dragging the map keeps pan and zoom. The spinner remains during the data requests. Open forms and unsaved changes disable the gesture to preserve them. The UnoMesa logo appears from launch. Once access checks and initial loading finish, it leaves with gentle movement and a soft glow. Reduce Motion uses a subtle transition. Entering a module shows a spinner until its initial data and layout are ready; later refreshes preserve open forms and filters. Password, two-step verification and access revocation keep their checks.", "Sign in by email, with Google, or with Continue with Apple when that option is available. For email sign-in, enter your email and select Next; then enter your password and select Sign in. Back lets you change the email. Create account is at the bottom. On iOS, Google opens a secure account chooser and completes sign-in in the same app screen. Canceling lets you try again. Email registration has two short steps. New accounts receive one 10-day Advanced trial; the Free trial notice shows time left and Choose plan opens subscription management. Registering again never restarts the trial. Exempt accounts retain their status.", "The complete map opens first. Tap a table to reserve it or view its schedule. Details open from the bottom on phones and on the right on tablets, leaving room for the map. Expand or collapse the panel using its button or dragging its heading; X closes it. Within the schedule, tap a reservation to reveal details and actions. Edit reservation and More, containing quote and delete actions, appear according to permissions. List stays visible to return to reservations. Date arrows change the day; tapping the date opens filters; the three-dot menu holds view selection, printing/PDF and floor editing. Use two fingers to zoom or pan up to 12×, including on the web. Selecting a table or reservation centers its location without shrinking the canvas. Names stay beside their areas; the Area selector shows full names. Fit appears after zooming. Choose tables keeps the selection; Save assignment confirms changes. Use the floor options menu to Hide area names or Show area names. This preference is remembered on this device and never deletes saved names.", "In Reservations, Quotes, Customers and Users, tap a card to view details and available actions. Closing returns to the list in place. The + button creates a record. Close panels with X, by tapping outside or swiping their heading; closing an options panel does not save changes or clear its fields.", "In the reservation list, change the day using the visible date, arrows or Today. Date and filters lets you select ranges or all dates. Options groups importing, downloading, printing and bulk selection according to permissions. Select enables checkboxes; Done returns to normal cards. Quote reminders open from their count.", "On your phone, Settings opens a list of sections available to your account. Choose a section and tap All settings to return to the list. Expandable groups keep your draft when collapsed. Save changes appears when edits are pending. Changing sections retains the confirmation to discard changes.", "In Schedules, swipe left on the header or tap Assign shifts to open the right panel; tap a cell to edit that employee and date. Schedule options groups assignment, copying and generation; printing and downloading has its own panel. In Reports, the selector groups filters and export, and tapping a row shows every column.", "On phones, Reservations, Quotes, Inbox and More sit at the bottom; large tablets use a left rail. More opens every menu option. You can also swipe one finger right over free content; swiping left inside the menu closes it. Maps, forms and horizontal lists keep their own gestures. The X button or tapping outside also closes the menu without moving the page. Forms open from below and keep unsaved-change confirmation. Google returns to app mode. Security verification normally runs in the background; if the provider requires interaction, the challenge is shown.", "App and web share the same account, permissions and data. Sessions last up to 30 days without activity, subject to service policy; signing out, device revocation or expiration requires sign-in again. Passwords are not stored and working offline is not supported."], "adminOnly": false},
{
  "tab": "reservations",
  "title": "Eliminar una reserva desde el plano",
  "titleEn": "Delete a reservation from the floor plan",
  "text": "Administrador y Gerente pueden enviar una reserva a la papelera desde el mapa o la agenda de una mesa.",
  "textEn": "Administrators and Managers can move a reservation to trash from the map or a table schedule.",
  "details": [
    "En Eliminar reserva, identifique a la persona que elimina o autoriza y escriba el motivo. Para un gerente, la autorización disponible puede depender de si la reserva tiene anticipo. Revise el importe mostrado antes de confirmar el envío a papelera.",
    "Al confirmar, la reserva deja de aparecer en listado, agenda y plano, y sus mesas quedan disponibles si no hay otra reserva en ese horario. Si está vinculada a una cotización, se aplica el mismo proceso existente del listado y la cotización vuelve a Pendiente. Operador y Solo lectura no pueden eliminar."
  ],
  "detailsEn": [
    "Under Delete reservation, identify the person deleting or authorizing it and enter the reason. For a manager, authorization can depend on whether the reservation has a deposit. Check the amount shown before confirming the move to trash.",
    "After confirmation, the reservation leaves the list, schedule and map, and its tables become available unless another booking overlaps. A linked quote follows the existing list workflow and returns to Pending. Operations and Read-only users cannot delete."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Armar el plano con guía paso a paso",
  "titleEn": "Build the floor plan with a step-by-step guide",
  "text": "Al entrar por primera vez a Editar plano, una guía te acompaña desde las áreas hasta guardar la distribución.",
  "textEn": "The first time you open Edit floor plan, a guide takes you from areas to saving the layout.",
  "details": [
    "1. Elige un área existente de Configuración o pulsa Agregar área. 2. Define Nivel del área; si hay otra planta, usa Agregar nivel en Mapa completo.",
    "3. Agrega mesas, elige nombre, capacidad, forma y tamaño, y arrástralas a su lugar. El contorno se ajusta al grupo. 4. En Mapa completo, acomoda las áreas en cada nivel. Activa Cambiar tamaño del área para ajustar su esquina.",
    "5. Revisa y pulsa Guardar plano y terminar. Después selecciona una mesa → Reservar esta mesa. Siguiente paso abre la vista correspondiente; Atrás permite revisar. Seguir sin guía cierra la ayuda y Guía paso a paso vuelve a abrirla. La guía recuerda que ya se mostró en este navegador; no guarda cambios del plano hasta confirmar. Solo Administrador y Gerente pueden editar."
  ],
  "detailsEn": [
    "1. Choose an existing area from Settings or select Add area. 2. Choose Area level; for another floor, use Add level in Complete map.",
    "3. Add tables, set names, capacity, shape and size, and drag them into place. The outline fits around the group. 4. In Complete map, arrange rooms on each floor. Enable Resize area to adjust a corner.",
    "5. Review and select Save floor plan and finish. Then select a table → Book this table. Next step opens the relevant view; Back lets you review. Continue without guide closes help and Step-by-step guide opens it again. The guide remembers being shown in this browser; layout changes are saved only when confirmed. Only Administrators and Managers can edit."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Sin mesa ni área y permisos del plano",
  "titleEn": "No table or area and floor plan permissions",
  "text": "Puede crear reservas y cotizaciones sin asignar ubicación. Solo Administrador y Gerente editan el plano.",
  "textEn": "Create reservations and quotes without assigning a location. Only Administrators and Managers edit the floor plan.",
  "details": [
    "Las reservas existentes con área y sin asignación de mesas se sincronizan como área completa, incluso si todavía no se configuraron mesas. Se usa su hora y la duración predeterminada (180 minutos si no se cambió); no se reescriben registros. Las asignaciones individuales existentes y sus duraciones se conservan. Canceladas y sin área no bloquean; sin hora válida no se marca ocupación. Editar muestra la misma ubicación. Para quitarla use Sin mesa ni área.",
    "Los formularios nuevos empiezan en Sin mesa ni área. Complete cliente, fecha, invitados y los demás datos; puede guardar sin crear áreas ni mesas. En cotizaciones debe agregar al menos un producto o servicio.",
    "Para asignar ubicación después, edite el evento y elija un área y, si corresponde, sus mesas. Sin mesa ni área limpia ambas selecciones; Deseleccionar mesas conserva el área. Cerrar sin guardar conserva la asignación anterior. Reservar esta mesa y crear desde un evento vinculado mantienen el contexto elegido.",
    "Editar plano, configurar mesas, tamaños, posiciones y niveles corresponde únicamente a Administrador y Gerente. Operador puede gestionar reservas y sus asignaciones, sin cambiar el diseño. Solo lectura puede consultar e imprimir según sus permisos. El soporte temporal tampoco edita el diseño. La autorización de guardado se refuerza con 47_PERMISOS_EDITAR_PLANO.sql; no reescribe registros."
  ],
  "detailsEn": [
    "Existing reservations with an area and no table assignment sync as entire-room bookings, even before tables are configured. Their event time and the default duration (180 minutes unless changed) determine occupancy; records are not rewritten. Existing individual assignments and durations remain unchanged. Canceled reservations and those without an area do not block seats; no valid time means no assumed occupancy. Editing shows the same location. Use No table or area to remove it.",
    "New forms start with No table or area. Enter the customer, date, guests and other details; save without creating rooms or tables. Quotes still need at least one product or service.",
    "To assign a location later, edit the event and choose an area and tables if needed. No table or area clears both selections; Deselect tables keeps the area. Closing without saving preserves the previous assignment. Book this table and drafts from linked events keep the selected context.",
    "Only Administrators and Managers can edit the floor plan, tables, sizes, positions and levels. Operations users can manage reservations and seating assignments without changing the layout. Read-only users can view and print according to their permissions. Temporary support cannot edit the layout either. 47_PERMISOS_EDITAR_PLANO.sql enforces the save permission without rewriting records."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Mapa completo, niveles y duración predeterminada",
  "titleEn": "Complete map, levels and default duration",
  "text": "Abra Mapa completo para ver el restaurante por niveles y seleccione un área o una mesa para trabajar.",
  "textEn": "Open Complete map to see the restaurant by level, then select an area or table to work.",
  "details": [
    "Editar plano es el botón morado que aparece después de Nueva reservación. En Mesas por área, elija el área y cambie Nivel del área; Guardar plano confirma el traslado de sus mesas, conservando reservas y cotizaciones. El contorno del área se ajusta automáticamente alrededor de las mesas según su tamaño y giro, sin moverlas. También en Mapa completo y sus PDF: se eliminan márgenes vacíos para facilitar acomodar las áreas. Arrastre el cuadro visible para moverlo; si dos áreas siguen encima, reubíquelas y guarde. En Mapa completo, Agregar nivel permite crear segundo, tercer piso y hasta 10 niveles. Cambie el nombre del nivel y asigne cada área desde Nivel del área. Arrastre el cuadro del área para moverlo. Para cambiar el tamaño, active Cambiar tamaño del área y arrastre la esquina marcada; las flechas del teclado también funcionan. Fondo transparente permite superponer áreas sin tapar mesas; desactive Mostrar contorno para unirlas visualmente. Guardar plano confirma todos los cambios.",
    "Las áreas activas de Configuración → Reservaciones aparecen automáticamente en el plano, inicialmente sin mesas si aún no tienen distribución. No hace falta agregarlas otra vez. Seleccione el área → Configurar mesas y guarde cuando esté listo. Abrir el mapa no escribe datos; se conservan las mesas y posiciones existentes. Las áreas nuevas empiezan en el primer nivel. Configuración muestra las mesas y capacidad de cada área. Toque una mesa para editar nombre, capacidad, forma o tamaño; Agregar o editar mesas abre el mismo plano. Mover un salón a otro nivel conserva sus mesas, reservas y cotizaciones.",
    "Las mesas numeradas usan M1, M2… en español y T1, T2… en inglés. Cambiar el idioma solo cambia su etiqueta; los nombres personalizados y las asignaciones se conservan. La duración inicial es 180 minutos. Administradores y gerentes pueden cambiarla en Configuración, en el plano o en los formularios. Al salir del campo se guarda como predeterminada para nuevos eventos, también en otros dispositivos. Espere Guardada para nuevas reservas. Las reservas y propuestas ya guardadas conservan su duración; cambiar solo la preferencia no las reescribe. Operador puede modificar la duración de un evento, sin cambiar la preferencia compartida.",
    "El plano consulta disponibilidad en segundo plano sin desmontar la vista, perder el nivel ni cerrar una agenda. Las selecciones guardadas se actualizan al guardar una reserva o cotización; los cambios de mesas aún sin guardar se conservan. Los detalles de menú, anticipo y observaciones se cargan al abrir la reserva para evitar descargar esos textos en cada consulta de disponibilidad.",
    "Para permitir cruces de mesas confirmados, aplique 45_CRUCES_HORARIO_CONFIRMADOS.sql en el proyecto Supabase conectado a UnoMesa; no repita 43 y 44 si ya están instalados. SQL 45 solo actualiza funciones, sin cambiar tablas ni registros existentes. El mapa completo es por nivel; las áreas superpuestas se muestran tal como se acomodaron. La agenda del mapa completo reúne las reservas de todas las áreas y niveles, incluidas las sin mesa, finalizadas y canceladas. Permite buscar, filtrar por área, consultar detalles y cotizaciones, o ubicar las mesas de una reserva. Ver todas las reservaciones activa el día completo en ambas vistas: cada mesa muestra todas sus reservas ordenadas, con personas y hora, y los colores reúnen las reservas activas del día. Seleccionar otra hora vuelve al filtro por horario; no modifica la hora ni la duración guardadas de ningún evento. En la vista por horario se mantienen dos líneas y +N si hay más. p significa personas; ↶ indica el día anterior. Seleccione la mesa para ver la agenda completa. Los asientos adicionales se calculan con la capacidad habitual y se muestran por reserva; para varias mesas, el extra corresponde al grupo completo. El número en cada mesa indica sus reservas activas del día; los colores corresponden al horario elegido. Seleccionar una mesa en Mapa completo abre su agenda en el panel y conserva el nivel, zoom y posición. Puede reservar, vincular, editar y asignar mesas desde esa misma vista. Todas las reservaciones devuelve la agenda general y activa la vista del día completo; Mesas por área cambia la vista solo cuando lo elige. Ver agenda del salón se activa con otro color y al pulsarlo otra vez muestra todas las reservas. El mapa aprovecha el espacio disponible y ajusta todas las áreas del nivel a la vista normal, sin barras de desplazamiento. La agenda queda al lado cuando hay espacio; en pantallas estrechas aparece debajo. Al hacer zoom, arrastre para recorrer el mapa; 100% restablece la vista completa. Ampliar mapa aumenta su altura sin cambiar la agenda de lugar. Los nombres son etiquetas pequeñas de una línea junto al borde, fuera de las mesas. Nombres permite ocultarlos o mostrarlos sin cambiar el zoom ni mover el plano; la preferencia se recuerda en este navegador. Los nombres largos se abrevian solo en el dibujo: el nombre completo y la disponibilidad se consultan al seleccionar el área. En tablet o móvil, use dos dedos para acercar, alejar y recorrer el mapa; también funcionan +/− y Mover mapa. El gesto de dos dedos cancela el arrastre de un área o mesa sin cambiar su tamaño ni posición. Al redimensionar un área, sus mesas se adaptan a su ancho y alto. Fecha, Hora y Duración están justo debajo del mapa, tanto en Mapa completo como en Mesas por área. Se conservan al cambiar de vista. Al cambiar de fecha se conserva el plano mientras llegan las nuevas reservas."
  ],
  "detailsEn": [
    "Edit floor plan is the purple button after New reservation. In Tables by area, select the area and change Area level; Save floor plan confirms moving its tables, keeping reservations and quotes. The area outline automatically fits around the tables according to their size and rotation, without moving them. This also applies to Complete map and its PDFs: empty margins shrink so rooms are easier to arrange. Drag the visible room to move it; if rooms still overlap, reposition them and save. In Complete map, Add level creates a second or third floor, up to 10 levels. Rename the level and assign each area with Area level. Drag a room to move it. To resize, enable Resize area and drag the marked corner; arrow keys also work. Transparent background lets rooms overlap without hiding tables; turn off Show border to connect them visually. Save floor plan confirms all changes.",
    "Active areas in Settings → Reservations automatically appear on the floor plan, with no tables if a layout has not been created. No need to add them again. Select the area → Set up tables and save when ready. Opening the map does not write data; existing tables and positions are kept. New areas start on the first level. Settings shows each area’s tables and capacity. Select a table to edit name, capacity, shape or size; Add or edit tables opens the same floor plan. Moving a room to another level keeps its tables, reservations and quotes.",
    "Numbered tables use T1, T2… in English and M1, M2… in Spanish. Switching language changes only the label; custom names and assignments are kept. Initial duration is 180 minutes. Administrators and managers can change it in Settings, the floor plan or forms. Leaving the field saves the default for new events, including other devices. Wait for Saved for new reservations. Existing reservations and proposals keep their own duration; changing only the default does not rewrite them. Operators can change an event duration without changing the shared default.",
    "Availability refreshes in the background without unmounting the view, losing the level or closing a schedule. Automatic refresh pauses during layout or assignment edits. Menu, deposit and notes load when a reservation is opened, avoiding text downloads on every availability refresh.",
    "To allow confirmed table overlaps, apply 45_CRUCES_HORARIO_CONFIRMADOS.sql in the Supabase project connected to UnoMesa; do not rerun installed SQL 43 or 44. SQL 45 only updates functions, without changing tables or existing records. Complete map shows one level at a time; overlapping areas appear where you placed them. The complete map agenda includes all areas and levels, including unassigned, finished and canceled reservations. Search, filter by area, open details and quotes, or locate a reservation’s tables. View all reservations enables the full day in both views: each table shows all its reservations in order, with guests and time, and colors summarize active day bookings. Choosing another time returns to the time filter; saved event times and durations never change. The time-filtered view keeps two lines and +N for more. p means people; ↶ marks the previous day. Select the table for its full schedule. Added seats are calculated against usual capacity and shown per reservation; for multiple tables the extra belongs to the whole group. Each table badge counts active day reservations; colors reflect the selected time window. Selecting a table in Complete map opens its side schedule and keeps the level, zoom and position. Book, link, edit and assign tables in that same view. All reservations restores the general schedule and enables the full-day view; Tables by area switches views only when you choose it. View room schedule changes color when active; tap again to see all reservations. The map uses the available space and fits all rooms on the level into the normal view, without scrollbars. The schedule stays beside it when space allows, or below on narrow screens. After zooming in, drag to explore; 100% restores the full view. Expand map increases its height without moving the schedule. Area names are small, single-line edge labels placed outside tables. Names hides or shows them without changing zoom or moving the map; this browser remembers the preference. Long names are shortened only on the drawing: select the area for its full name and availability. On tablets and phones, use two fingers to zoom and pan; +/− and Pan map also work. Two fingers cancel any area or table drag without changing its size or position. Resizing an area scales its tables to its width and height. Date, Time and Duration sit directly below the map in both Complete map and Tables by area. They stay in sync when switching views. Changing the date keeps the map in place while new reservations load."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Agenda por mesa, salón reservado y nueva reservación",
  "titleEn": "Table schedule, full room and new reservation",
  "text": "Seleccione una mesa del plano para ver su agenda, crear una reserva o usar Vincular reservación para asignarle una reserva existente.",
  "textEn": "Select a table on the floor plan to view its schedule, create a booking or use Link reservation to assign an existing one.",
  "details": [
    "La agenda muestra cliente, teléfono, personas, mesas, hora de inicio y fin, estado, menú, anticipo y método de pago (si están visibles en el listado), y observaciones. Incluye eventos de la noche anterior que continúan ese día. Las finalizadas se conservan para consulta; las canceladas y papelera no ocupan mesas.",
    "Fecha, Desde y Duración definen la disponibilidad. Área completa reservada identifica una reserva del área completa. Salón sin disponibilidad indica que ninguna mesa está libre durante todo el intervalo consultado, incluso si son reservas distintas. Cambie la hora para revisar otro turno.",
    "Para crear desde el plano, seleccione una mesa → Reservar esta mesa; o Reservar área completa. Se abre el formulario habitual con la misma fecha, hora, área y mesa ya seleccionada; Plano y Lista conservan esa selección al cargar. Reservar área completa precarga todo el salón. Complete cliente, personas y demás datos; revise la selección y guarde. Seleccionar la mesa por sí solo no crea una reserva. Vincular reservación permite elegir una reserva existente del día: revise las mesas y confirme con Guardar asignación. Si la reserva pertenecía a otra área, guardar reemplaza su selección; se conserva la misma reserva y su cotización.",
    "Un área sin mesas configuradas puede reservarse completa; agregue mesas después en Editar plano. El Área de arriba controla el mismo salón del plano y muestra las mesas seleccionadas, por ejemplo Salón principal - Mesa 1 + Mesa 2, tanto en reservaciones como en cotizaciones. Elija Mesas individuales o Área completa; puede tocar las mesas en Plano o marcarlas en Lista y la selección se conserva al alternar. Área completa reúne todas sus mesas; quitar una vuelve a mesas individuales. Los campos activados aparecen directamente en el formulario. El administrador elige cuáles mostrar desde Configuración → Reservaciones → Campos del formulario de reservación; ocultarlos conserva los valores guardados. Usar área completa selecciona todas las mesas del área. El botón separado Deseleccionar mesas, en terracota, desmarca todas en Plano y Lista y desactiva Área completa, conservando el área y la duración. Puede elegir otras mesas después; el cambio solo se aplica al guardar el evento. El cambio se confirma al guardar. Si se guarda el área sin mesas individuales, la reservación ocupa el área completa. Para no bloquear ubicación, use Sin mesa ni área. Plano y Lista comparten las mismas marcas; el resumen conserva su espacio para que el formulario no salte. Se recuerda la última vista del formulario y de Reservaciones, incluido Mapa completo, en este navegador.",
    "En cada reserva del mapa completo, la lista lateral y la agenda están visibles Editar reserva y Ver cotización; si no tiene cotización, Crear cotización y Vincular cotización. Vincular abre las cotizaciones sin reserva vinculada y actualiza el mismo evento con los datos y mesas de la cotización. No exige reactivar antes una reserva cancelada: al confirmar queda Confirmada. Solo lectura puede consultar. La demo permite crear reservas ficticias desde el plano, pero no cotizaciones reales."
  ],
  "detailsEn": [
    "The schedule shows customer, phone, guests, tables, start and end times, status, menu, deposit and payment method (when visible in List), and notes. It includes reservations continuing from the previous night. Finished reservations remain for reference; canceled and trashed ones do not occupy tables.",
    "Date, From and Duration define availability. Entire area reserved identifies a whole-area booking. Room unavailable means no table stays free throughout the selected interval, even for separate reservations. Change the time to check another service.",
    "To create from the floor plan, select a table → Book this table; or Book entire area. The regular form opens with the same date, time, area and selected table; Map and List retain that selection after loading. Book entire area preselects the whole area. Complete customer, guests and other fields; review the selection and save. Selecting a table alone does not create a reservation. Link reservation lets you choose an existing day booking: review the tables and confirm with Save assignment. If it belonged to another area, saving replaces its selection; the reservation and quote stay linked.",
    "An area without configured tables can be used to save events without seating; add its tables later in Edit floor plan. The Area above controls the same room as the floor plan and shows selected tables, such as Main room - Table 1 + Table 2, in both reservations and quotes. Choose Individual tables or Entire area; tap tables in Map or check them in List and the selection stays the same when switching views. Entire area includes all its tables; removing one switches to individual tables. Enabled fields appear directly in the form. The administrator chooses what to show under Settings → Reservations → Reservation form fields; hiding them keeps saved values. Use entire area selects all tables in the area. The separate terracotta Deselect tables button clears both Map and List and turns off Entire area, keeping the area and duration. You can select other tables afterward; changes apply only when you save the event. Save confirms the change. Without configured tables, the event keeps its area without seating. Map and List share the same selected tables; the summary keeps its space so the form does not jump. This browser remembers the last form and Reservations view, including Complete map.",
    "Every reservation in the complete map, side list and schedule shows Edit reservation and View quote; without a quote, Create quote and Link quote are visible. Link quote opens quotes without a linked reservation and updates the same event with quote details and tables. A canceled reservation need not be reactivated first: linking marks it Confirmed. Read-only can consult. The demo creates sample reservations from the floor plan but no real quotes."
  ],
  "adminOnly": false
},
{
  "tab": "quotes",
  "title": "Cotizaciones conectadas con mesas y área completa",
  "titleEn": "Quotes connected to tables and whole areas",
  "text": "Propuesta de mesas guarda los lugares previstos en una cotización. La disponibilidad se confirma al convertirla o vincularla a una reservación.",
  "textEn": "Proposed tables saves the intended seating in a quote. Availability is confirmed when converting or linking it to a reservation.",
  "details": [
    "En una cotización nueva o sin reserva vinculada, seleccione una o varias mesas o el área completa, y duración. La propuesta no bloquea lugares; puede coincidir con otras cotizaciones o reservas. El formulario lo avisa y la disponibilidad se valida al confirmar.",
    "Convertir en reservación lleva las mesas propuestas a la nueva reserva y comprueba el horario y la capacidad. Si alguna mesa está ocupada, puede elegir Revisar o Guardar de todos modos. Con SQL 45, confirmar permite el cruce y conserva ambas reservas; Revisar cancela la conversión completa. No se crea una reserva incompleta.",
    "Vincular con una reservación existente reemplaza sus datos y mesas por los de la cotización. Se valida disponibilidad en la fecha, hora y cantidad de invitados cotizadas. Si la cotización solo tiene área, se muestra Área completa; si la cotización no tiene área ni mesas, se conserva la ubicación de la reserva. Un cruce requiere Guardar de todos modos; la capacidad insuficiente permite confirmar asientos adicionales. La revisión previa requiere SQL 66.",
    "Para una cotización ya vinculada, la sección muestra Mesas de la reservación. Guardar comprueba y actualiza esas mesas dentro de la misma operación de guardado de la cotización. Desde la agenda del plano use Ver cotización; si no tiene una, Crear cotización abre el formulario vinculado a esa reserva.",
    "Estas funciones están disponibles en UnoMesa funcional y requieren las ampliaciones 43 y 44; los cruces confirmados requieren además 45 y los asientos adicionales requieren 46. No repita los SQL ya instalados. La vista de ejemplo del plano no escribe cotizaciones ni datos reales."
  ],
  "detailsEn": [
    "For a new or unlinked quote, choose one or more tables or an entire area, plus duration. The proposal does not block seats; it may overlap other quotes or reservations. The form warns about this, and availability is checked on confirmation.",
    "Convert to reservation transfers the proposed tables to the new reservation and checks time and capacity. For booked tables, choose Review or Save anyway. With SQL 45, confirmation allows the overlap and keeps both reservations; Review cancels the entire conversion. No incomplete reservation is created.",
    "Linking to an existing reservation replaces its details and tables with those from the quote. Availability uses the quoted date, time and guest count. An area-only quote shows Entire area; a quote without an area or tables keeps the reservation’s original location. Overlaps require Save anyway; insufficient capacity allows confirmation of added seats. Pre-link review requires SQL 66.",
    "For a linked quote, the section shows Reservation tables. Saving checks and updates those tables in the same transaction as the quote. In the floor-plan schedule choose View quote; if none is linked, Create quote opens the form for that reservation.",
    "These features are available in UnoMesa funcional and require extensions 43 and 44; confirmed overlaps also require 45 and added seats require 46. Do not rerun installed SQL files. Floor-plan sample mode does not write quotes or real data."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Plano de mesas: prueba, áreas y distribución",
  "titleEn": "Floor plan: demo, areas and layout",
  "text": "Reservaciones → Plano de mesas muestra una vista opcional del salón. El Listado conserva las funciones anteriores.",
  "textEn": "Reservations → Floor plan shows an optional dining-room view. List keeps the existing features.",
  "details": [
    "Puede usar Probar con datos de ejemplo antes de activar el guardado. La franja Vista de prueba identifica datos ficticios; los cambios se pierden al salir y nunca se guardan en su restaurante. Volver a mis datos vuelve a consultar sus registros.",
    "Para guardar entre computadoras, el administrador debe aplicar 43_PLANO_MESAS.sql y después 44_PLANO_FORMULARIOS_COTIZACIONES.sql, en el mismo proyecto Supabase de UnoMesa. Añada 45_CRUCES_HORARIO_CONFIRMADOS.sql para cruces confirmados y 46_ASIENTOS_ADICIONALES.sql para asientos adicionales. Ejecute solo los archivos pendientes, en ese orden. 43 y 44 añaden tablas y funciones separadas; 45 y 46 actualizan funciones. Al instalarlos no se reescriben clientes, cotizaciones ni reservaciones. No sustituye la instalación existente. Sin estas ampliaciones la aplicación muestra la opción de prueba.",
    "Administrador y Gerente: Crear mi plano o Editar plano → área del restaurante → agregar mesas → Guardar plano. Agregar área permite crear un salón desde el plano y guardarlo de inmediato en Configuración y en los formularios, o elegir uno existente sin duplicarlo. Guardar plano confirma la distribución; cancelar su diseño conserva el área del catálogo. En planos antiguos con otro nombre, elija una vez el Área del restaurante correspondiente. Arrastre las mesas; cambie capacidad, forma, orientación y Tamaño de mesa (40–100%). El tamaño visual no cambia su capacidad.",
    "El plano admite hasta 20 áreas y 200 mesas. Las nuevas asignaciones guardan el área compartida junto con las mesas; abrir el plano o cambiar su diseño no reescribe eventos anteriores. Una mesa o área con asignaciones guardadas no puede eliminarse; quite antes esas asignaciones. En móvil, desplace el plano horizontalmente y use el panel debajo.",
    "Ocultar menú / Mostrar menú amplía el espacio sin salir de la vista. Recuerda la preferencia en este navegador, separada entre móvil y pantallas grandes. En móvil el menú se abre encima del contenido. El módulo está disponible con Reservaciones en todos los planes. Operador puede asignar mesas; no editar el diseño. Solo lectura puede consultar, imprimir y descargar PDF. Los permisos y la suscripción se verifican otra vez al guardar."
  ],
  "detailsEn": [
    "Use Try sample data before activating saved layouts. The Demo view banner identifies sample records; changes are lost on exit and never saved to your restaurant. Back to my data reloads your records.",
    "To save across computers, the administrator must apply 43_PLANO_MESAS.sql followed by 44_PLANO_FORMULARIOS_COTIZACIONES.sql, in the same Supabase project used by UnoMesa. Add 45_CRUCES_HORARIO_CONFIRMADOS.sql for confirmed overlaps and 46_ASIENTOS_ADICIONALES.sql for added seats. Run only missing files, in that order. 43 and 44 add separate tables and functions; 45 and 46 update functions. Installation does not rewrite customers, quotes or reservations. It does not replace the existing installation. Without these extensions, the application offers the demo.",
    "Administrator and Manager: Create my floor plan or Edit floor plan → restaurant area → add tables → Save floor plan. Add area creates a room directly from the floor plan and immediately saves it in Settings and forms, or reuses an existing one without duplication. Save floor plan confirms the layout; canceling the design keeps the catalog area. For older layouts with another name, choose the matching Restaurant area once. Drag tables and change capacity, shape, rotation and Table size (40–100%). Visual size does not change capacity.",
    "The plan supports up to 20 areas and 200 tables. New assignments save the shared area together with tables; opening or designing the plan does not rewrite earlier events. A table or area with saved assignments cannot be deleted; remove those assignments first. In the app, use two fingers to zoom or pan; tap a table to open its contextual panel.",
    "Hide menu / Show menu expands the workspace without leaving the view. This browser remembers the choice separately for mobile and larger screens. On mobile the menu opens over the content. The view is available with Reservations on every plan. Operator can assign tables but cannot edit the design. Read-only can view, print and download PDF. Permissions and subscription are checked again when saving."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Asignar mesas, reservar un área completa y liberar lugares",
  "titleEn": "Assign tables, reserve an entire area and release seats",
  "text": "En Plano de mesas, elija la fecha y una reservación del panel para seleccionar una o varias mesas.",
  "textEn": "In Floor plan, choose a date and a reservation in the panel to select one or more tables.",
  "details": [
    "La lista muestra reservas activas del día, sus personas y si tienen mesa. Busque por cliente, teléfono o área, o active Solo sin mesa. Las canceladas y las de papelera no ocupan mesas. Una reserva sin hora debe editarse primero en el Listado.",
    "Elija la reservación, revise su hora, indique Duración estimada entre 15 y 1,440 minutos y seleccione mesas. Si el grupo supera la capacidad, SQL 46 permite confirmar asientos adicionales para esa reserva. Guardar asignación confirma las mesas; seleccionar o cambiar de área todavía no guarda. Si una mesa está ocupada, puede elegir Revisar o Guardar de todos modos. La confirmación permite el cruce horario; se siguen comprobando capacidad, permisos y cambios recientes.",
    "Reservar esta área completa bloquea todas las mesas de esa área durante el evento, incluidas las mesas que se agreguen después. El área necesita al menos una mesa. Al guardar se actualiza también el Área de esa reserva. Cada selección usa un solo salón; elegir una mesa de otro salón reemplaza las mesas anteriores al guardar. Cambiar la pestaña del salón sin elegir otra mesa solo permite consultar.",
    "Los estados del salón son Reservada, En mesa y Finalizada. Finalizada libera las mesas al guardar y conserva la asignación para consulta; no cambia el estado comercial, cobros o importes de la reservación. Quitar asignación pide confirmación y conserva la reservación.",
    "Solo las asignaciones guardadas bloquean lugares. Las reservas antiguas empiezan sin mesa y deben asignarse; una mesa disponible no demuestra que todas las reservas del restaurante ya estén acomodadas. No incluye pedidos, POS, cobros por mesa, mensajes ni lista de espera."
  ],
  "detailsEn": [
    "The list shows active reservations for the day, guests and table assignments. Search by customer, phone or area, or enable Unassigned only. Canceled and trashed reservations do not occupy tables. Edit a reservation without an event time in List first.",
    "Select a reservation, check its time, enter an Estimated duration from 15 to 1,440 minutes and select tables. If the party exceeds usual capacity, SQL 46 lets you confirm added seats for that reservation. Save assignment confirms tables; selecting or switching areas alone does not save. For booked tables, choose Review or Save anyway. Confirmation permits the time overlap; capacity, permissions and recent-change checks still apply.",
    "Reserve this entire area blocks every table in that area during the event, including tables added later. The area needs at least one table. Saving also updates that reservation’s Area. Each selection uses one room; choosing a table in another room replaces the previous tables when saved. Switching room tabs without choosing a different table only changes the view.",
    "Dining-room statuses are Reserved, Seated and Finished. Saving Finished releases tables while keeping the assignment for reference; it does not change the reservation business status, payments or amounts. Remove assignment asks for confirmation and keeps the reservation.",
    "Only saved assignments block seats. Existing reservations begin unassigned and need table assignments; an available table does not mean every reservation has been seated. This feature does not include orders, POS, table billing, messages or a waitlist."
  ],
  "adminOnly": false
},
{
  "tab": "reservations",
  "title": "Disponibilidad del plano, cruces de horario e impresión",
  "titleEn": "Floor-plan availability, time conflicts and printing",
  "text": "Fecha, Desde y Duración definen el intervalo consultado; al seleccionar una reserva se usa su hora y duración.",
  "textEn": "Date, From and Duration define the requested interval; selecting a reservation uses its time and duration.",
  "details": [
    "Verde significa Disponible; azul intenso con texto blanco, Reservada; naranja, En mesa; rojo, Revisar. La disponibilidad es para todo el intervalo elegido e incluye cruces de medianoche hasta 24 horas. El fin de una asignación puede coincidir con el inicio de otra. No es seguimiento automático de presencia física.",
    "Las horas de eventos se usan tal como están guardadas; no se convierten por la zona horaria de la computadora ni por el país. Hoy sí se determina con la fecha del dispositivo. Use Fecha para elegir el día del restaurante si está en otra zona.",
    "Guardar comprueba cruces y capacidad en la base de datos. Con SQL 45, Guardar de todos modos permite un cruce explícitamente confirmado y conserva ambas reservas; Revisar mantiene el borrador. Capacidad, permisos y cambios recientes siguen validándose. Si otra pantalla cambió la asignación o el plano, aparece un aviso para Actualizar; el borrador no se sobrescribe silenciosamente. Actualizar pide descartar cambios pendientes.",
    "Con la integración 44 activa, el formulario guarda reservación y mesas juntas: un cruce o asientos adicionales sin confirmar cancelan todo el guardado. SQL 45 permite confirmar el cruce horario; SQL 46 añade una confirmación separada para asientos adicionales. También se comprueban las mesas de la reserva vinculada al guardar su cotización. Si una edición externa o una versión anterior cambia el evento, puede aparecer Revisar; actualice la asignación. Una reserva con mesas necesita hora. Quitar asignación en el panel del plano libera las mesas y conserva el evento.",
    "La disponibilidad se actualiza cada 30 segundos en segundo plano mientras está visible y no se edita diseño o asignación; conserva el nivel, el desplazamiento y la agenda. Actualizar consulta de inmediato. No se muestra disponibilidad parcial si falla la consulta o hay más de 2,000 reservas entre el día anterior, el seleccionado y el siguiente.",
    "Más opciones → Imprimir o Descargar PDF permite Solo plano, Plano y reservaciones, Solo reservaciones o Reservaciones con datos completos. Áreas y niveles permite Mapa completo (una página por nivel), Un nivel o el área/nivel que estaba viendo, siempre sin recorte del zoom. La lista permite todas las áreas o las del plano, e incluir canceladas. Incluye eventos que continúan del día anterior. Los datos completos añaden menú, anticipo y método si están habilitados, vínculo con cotización y observaciones. Cierre el editor o una asignación pendiente antes de imprimir. Descargar PDF crea un archivo A4 horizontal. PDF listo deja los enlaces Descargar archivo y Abrir PDF si el navegador no inicia la descarga. En iPhone/iPad puede abrirse en el visor para guardar o compartir; los datos ficticios se identifican como DEMO."
  ],
  "detailsEn": [
    "Green means Available; strong blue with white text, Reserved; orange, Seated; red, Review. Availability covers the entire selected interval, including midnight crossings up to 24 hours. One assignment can end exactly when another begins. This is not automatic tracking of physical occupancy.",
    "Event times are used as saved; they are not converted by the computer timezone or country. Today does use the device date. Use Date to select the restaurant day if you are in another timezone.",
    "Saving checks capacity and time conflicts in the database. With SQL 45, Save anyway allows an explicitly confirmed overlap and keeps both reservations; Review preserves the draft. Capacity, permissions and recent-change checks still apply. If another screen changes the assignment or floor plan, a Refresh notice appears; drafts are not silently overwritten. Refresh asks to discard pending changes.",
    "With integration 44 active, the form saves reservation and tables together: an unconfirmed overlap or added seats cancel the entire save. SQL 45 permits confirmed time overlaps; SQL 46 adds a separate added-seat confirmation. Saving a linked quote also checks its reservation tables. An external edit or older version may cause Review; update the assignment. A reservation with tables needs an event time. Remove assignment in the map panel frees tables and keeps the event.",
    "Availability refreshes every 30 seconds in the background while visible and no layout or assignment is being edited; it keeps the level, scroll and schedule. Refresh queries immediately. Partial availability is not displayed after a failed query or when more than 2,000 reservations span the previous, selected and next day.",
    "More options → Print or Download PDF offers Map only, Map and reservations, Reservations only or Reservations with full details. Rooms and floors offers Complete map (one page per floor), One floor or the area/floor you were viewing, always without the zoom crop. Choose all areas or visible map areas, and whether to include canceled bookings. Overnight events are included. Full details add menu, deposit and method when enabled, quote link status and notes. Close the editor or pending assignment before printing. Download PDF creates an A4 landscape file. PDF ready keeps Download file and Open PDF links available if the browser does not start the download. On iPhone/iPad it may open in the viewer to save or share; sample data is marked DEMO."
  ],
  "adminOnly": false
},
  {
    tab: "quotes",
    title: "Nombre y buscador de clientes en una sola casilla",
    titleEn: "Customer name and search in one field",
    text: "En los formularios de Cotizaciones y Reservaciones, Nombre del cliente también busca clientes guardados.",
    textEn: "In Quote and Reservation forms, Customer name also searches saved customers.",
    details: [
      "Escriba al menos dos caracteres del nombre, teléfono o correo. Las sugerencias aparecen debajo de la misma casilla y muestran nombre y datos de contacto para distinguir personas con nombres iguales. Se buscan clientes activos del restaurante actual; los clientes en papelera no aparecen.",
      "Pulse una sugerencia o use las flechas del teclado y Enter. La casilla queda con el nombre del cliente y la reservación completa su teléfono; la cotización completa teléfono y correo. Revise esos datos antes de guardar. Enter sin una sugerencia resaltada no selecciona automáticamente a otra persona.",
      "Para un cliente nuevo, escriba su nombre y complete sus datos de contacto sin seleccionar una sugerencia. Se usa la comprobación de duplicados al guardar; escribir o buscar no crea registros. Si buscó por teléfono o correo y no eligió una coincidencia, sustituya ese texto por el nombre de la persona antes de guardar.",
      "Si cambia el nombre después de elegir un cliente guardado, se quita esa selección y se vacían los contactos de la persona anterior en el borrador. Elija otra sugerencia o complete los datos del nuevo cliente. Los demás datos del evento se conservan. Para corregir la ficha del cliente, use Clientes → Editar; el buscador no modifica esa ficha.",
      "La lista muestra hasta 20 coincidencias con desplazamiento. Siga escribiendo para precisar la búsqueda. Si falla la consulta, pulse Reintentar; el borrador se conserva. Esc o salir de la casilla cierra las sugerencias. Cancelar el formulario no guarda cambios."
    ],
    detailsEn: [
      "Type at least two characters of a name, phone or email. Suggestions appear below the same field and show names and contact details to distinguish people with the same name. Search includes active customers in the current restaurant; customers in trash do not appear.",
      "Click a suggestion or use the arrow keys and Enter. The field shows the customer's name; reservations fill in their phone, and quotes fill in phone and email. Review these details before saving. Enter without a highlighted suggestion does not automatically select another person.",
      "For a new customer, enter their name and contact details without choosing a suggestion. The existing duplicate check runs when saving; typing or searching creates no records. If you searched by phone or email without choosing a match, replace that search text with the person's name before saving.",
      "Editing the name after selecting a saved customer clears that selection and the previous person's contact details in the draft. Choose another suggestion or enter the new customer's details. Other event details stay unchanged. To correct a customer's saved profile, use Customers → Edit; the search field does not modify that profile.",
      "The list shows up to 20 matches and scrolls. Keep typing to narrow the search. If the search fails, select Retry; your draft is preserved. Esc or leaving the field closes suggestions. Canceling the form saves no changes."
    ],
    adminOnly: false
  },
  {
    tab: "quotes",
    title: "Vincular una cotización a una reservación existente",
    titleEn: "Link a quote to an existing reservation",
    text: "En Cotizaciones, use Vincular a reservación junto a una cotización guardada sin vínculo.",
    textEn: "In Quotes, select Link to existing reservation beside a saved, unlinked quote.",
    details: [
      "Busque la reserva por cliente, teléfono o área. Puede filtrar también por fecha del evento. El listado tiene desplazamiento y páginas de hasta 50 resultados; no está limitado a las reservas de hoy.",
      "Aparecen todas las reservaciones de esta sucursal sin cotización y fuera de la papelera, de cualquier fecha, estado o cantidad de invitados, incluidas las canceladas. La fecha es un filtro opcional.",
      "Seleccione la reserva y compare cliente, fecha, hora, área, invitados y anticipo. Pulse Revisar vínculo para ver los valores actuales y los que quedarán. Solo Confirmar vínculo guarda. Cancelar cierra sin cambios; elegir una fila todavía no guarda el vínculo.",
      "La reserva queda Confirmada y la cotización Convertida. La cotización reemplaza cliente, teléfono, fecha, hora, área, invitados, menú, importes, anticipo, método de pago, notas internas y mesas de esa reserva. Se conserva el ID de la reserva y no se crea otra. Al guardar ediciones posteriores de la cotización, esos datos vuelven a actualizarse en la reserva.",
      "Solo se permite una relación por evento, dentro de la misma sucursal. Los vínculos existentes, incluso en papelera, no se sustituyen. Administrador, Gerente y Operador pueden vincular; Solo lectura no. Desde Reservaciones o su listado en el plano, Vincular a cotización aparece solo cuando la reserva no tiene una. SQL 66 valida el vínculo revisado y guarda los cambios juntos."
    ],
    detailsEn: [
      "Search by customer, phone or area. You can also filter by event date. The list scrolls and has pages of up to 50 results; it is not limited to today's reservations.",
      "All reservations in this location without a quote and outside trash are available, regardless of date, status or guest count, including canceled ones. The date filter is optional.",
      "Select the reservation and compare customer, date, time, area, guests and deposit. Select Review link to see current and resulting values. Only Confirm link saves. Cancel closes without changes; selecting a row alone does not save the link.",
      "The reservation becomes Confirmed and the quote Converted. Quote customer, phone, date, time, area, guests, menu, amounts, deposit, payment method, internal notes and tables replace reservation values. Its ID is retained; no second reservation is created. Later quote saves update these reservation details again.",
      "Only one relationship per event is allowed within the same location. Existing relationships, including those in trash, are not replaced. Administrator, Manager and Operator can link; Read-only cannot. Reservations and the floor-plan list show Link quote only when a reservation has none. SQL 66 validates the reviewed link and saves the changes together."
    ],
    adminOnly: false
  },
{"tab": "settings", "title": "Cambio seguro del correo de acceso", "titleEn": "Secure login email change", "text": "Configuración → Cuenta permite cambiar el correo mediante códigos en ambas direcciones.", "textEn": "Settings → Account lets you change your email using codes sent to both addresses.", "details": ["Escriba el correo nuevo dos veces y pulse Enviar códigos. Debe haber ingresado con contraseña y completado la verificación en dos pasos si la tiene activada.", "Recibirá un código en el correo actual para autorizar el cambio y otro en el nuevo para comprobar que también es suyo. Escriba ambos códigos dentro de la misma sesión de UnoMesa que los solicitó. No hay enlaces para confirmar. Una persona que reciba por error el código del correo nuevo no puede completar el cambio por sí sola.", "Los códigos duran 10 minutos, tienen hasta cinco intentos y solo sirven para esa solicitud. Solicitar códigos nuevos invalida los anteriores; espere al menos un minuto entre envíos. Cancelar cambio conserva el correo actual. Si inició otra solicitud desde otra sesión, solo la más reciente es válida.", "Mientras está pendiente se mantiene el correo anterior. Actualizar estado recupera una solicitud pendiente de esta sesión o comprueba el resultado si perdió conexión. Después de confirmar se mantiene su usuario, sus permisos y los datos del restaurante, y se cierran sus demás sesiones. Use el correo nuevo en el próximo ingreso.", "Se intenta avisar al correo anterior cuando el cambio se completa; un fallo de ese aviso no revierte un cambio completado. Si no tiene acceso al correo anterior, contacte a support@unomesa.com para verificar su identidad. Soporte temporal no puede cambiar el correo de otro usuario."], "detailsEn": ["Enter the new email twice and select Send codes. You must have signed in with a password and completed two-step verification if enabled.", "One code arrives at your current email to authorize the change, and another at your new email to prove that you control it too. Enter both codes in the same UnoMesa session that requested them. There are no confirmation links. Someone who receives the new-email code by mistake cannot complete the change alone.", "Codes expire after 10 minutes, allow up to five attempts and work only for that request. Request new codes invalidates earlier codes; wait at least one minute between sends. Cancel change keeps your current email. If you start a new request in another session, only the latest request is valid.", "Your previous email stays active while the change is pending. Refresh status restores this session’s pending request or checks the result after a lost connection. Confirming preserves your user, permissions and restaurant data, and closes your other sessions. Use the new email for your next sign-in.", "An email notification is attempted to the previous address on completion; delivery failure does not undo a completed change. If you cannot access your previous email, contact support@unomesa.com for identity verification. Temporary support cannot change another user’s email."], "adminOnly": false},
{"tab": "settings", "title": "Editar áreas y desplazar las listas", "titleEn": "Edit areas and scroll lists", "text": "Las áreas de Reservaciones y Horarios se administran por separado en Configuración.", "textEn": "Reservation and Schedule areas are managed separately in Settings.", "details": ["En Configuración → Reservaciones → Áreas para reservaciones, pulse Editar junto al área, cambie su nombre y pulse Guardar cambios. Cancelar descarta el cambio. Estas áreas también se usan en Cotizaciones.", "En Configuración → Horarios → Áreas, pulse Editar, cambie el nombre y pulse Guardar cambios. Se actualiza la misma área y se conservan sus asignaciones a empleados y horarios. No hace falta eliminarla y crearla de nuevo.", "Ambas listas muestran como máximo 10 filas a la vez y limitan su altura en pantallas pequeñas. Desplácese con mouse, trackpad, teclado o dedo para consultar más áreas; el formulario queda fuera de la lista. Turnos también tiene desplazamiento.", "Renombrar un área conserva su identificador. No reescribe los textos de área guardados en reservaciones o cotizaciones anteriores. Los permisos para administrar cada catálogo siguen siendo los de su cuenta."], "detailsEn": ["In Settings → Reservations → Reservation areas, select Edit beside the area, change its name and select Save changes. Cancel discards the change. These areas are also used in Quotes.", "In Settings → Schedules → Areas, select Edit, change the name and select Save changes. The same area is updated and its employee and schedule assignments stay linked. There is no need to delete and recreate it.", "Both lists show at most 10 rows at once and limit their height on small screens. Scroll with a mouse, trackpad, keyboard or finger to see more areas; the form stays outside the list. Shifts also scroll.", "Renaming an area preserves its identifier. It does not rewrite area text stored in previous reservations or quotes. Your account’s existing permissions still apply to each catalog."], "adminOnly": false},
{"tab": "settings", "title": "Editar turnos y desplazar la lista", "titleEn": "Edit shifts and scroll the list", "text": "Configuración → Horarios → Turnos permite editar y consultar los turnos en una lista compacta.", "textEn": "Settings → Schedules → Shifts lets you edit and browse shifts in a compact list.", "details": ["Pulse Editar junto al turno. Se carga el nombre, entrada y salida (Hora o Texto), incluidas las horas ocultas de cálculo. Use Guardar cambios o Cancelar.", "El turno conserva su identidad y sus asignaciones. Editarlo actualiza cómo se muestra y calcula en todos los horarios que lo utilizan, incluidos los anteriores. Si necesita una variante solo para fechas nuevas, cree otro turno.", "Se muestran como máximo 10 filas a la vez (menos en pantallas pequeñas); use la rueda del mouse, el trackpad, las flechas con la lista enfocada o deslice con el dedo para ver el resto. El formulario queda fuera de la lista desplazable."], "detailsEn": ["Select Edit beside the shift. Its name, start and end (Time or Text), including hidden calculation times, load into the form. Use Save changes or Cancel.", "The shift keeps its identity and assignments. Editing updates its display and calculation in all schedules using it, including previous dates. Create a separate shift for a variant that should only apply to new dates.", "At most 10 rows appear at once (fewer on small screens); use the mouse wheel, trackpad, arrow keys with the list focused, or swipe to see more. The form stays outside the scrollable list."], "adminOnly": false},
{"tab": "settings", "title": "Solicitudes de soporte resueltas", "titleEn": "Resolved support requests", "text": "Soporte puede marcar una solicitud como resuelta e indicar la solución.", "textEn": "Support can mark a request as resolved and describe the solution.", "details": ["La cuenta de soporte dispone de Marcar como resuelta en el listado y dentro del restaurante. Requiere permiso vigente y una nota de 5 a 2000 caracteres.", "Resolver termina inmediatamente el acceso temporal. El administrador ve Solicitud resuelta y la nota en Configuración → Soporte → Solicitudes e historial; pulse Actualizar para cargar cambios recientes.", "Se intenta enviar un correo al administrador principal actual. Si falla, la resolución se conserva y soporte puede reintentar el correo desde la solicitud resuelta. Para nuevas revisiones el administrador debe autorizar un nuevo acceso."], "detailsEn": ["The support account can select Mark as resolved in the list and inside the restaurant. It requires valid access and a note of 5 to 2000 characters.", "Resolving immediately ends temporary access. The administrator sees Request resolved and the note in Settings → Support → Requests and history; select Refresh to load recent changes.", "An email is attempted to the current primary administrator. If it fails, the resolution remains saved and support can retry email from the resolved request. A new review requires a new authorization."], "adminOnly": false},
{
  "tab": "schedules",
  "title": "Impresión corrida, áreas y escala",
  "titleEn": "Continuous printing, areas and scale",
  "text": "En Horarios, pulse Imprimir o Descargar PDF para elegir la distribución y escala.",
  "textEn": "In Schedules, select Print or Download PDF to choose the layout and scale.",
  "details": [
    "Corrido coloca las áreas una debajo de otra con poca separación y aprovecha el espacio disponible. Página por área comienza cada área y bloque de fechas en otra hoja; si un área es grande, puede ocupar varias hojas.",
    "Escala de impresión ofrece 70%, 80%, 90%, 100%, 110% y 120%. Menor escala reduce letras, relleno y altura de filas; el documento vuelve a calcular saltos para mover el contenido hacia arriba. Elija una escala legible.",
    "En el cuadro de opciones, seleccione la distribución y escala antes de confirmar. Ambos usan el mismo formato A4 horizontal. Cambiar el zoom del visor o la escala del diálogo después de generar un PDF solo reduce sus páginas; no reúne áreas. Para reorganizar, vuelva a UnoMesa y genere nuevamente.",
    "Las fechas se repiten al continuar tablas, los colores cubren las casillas y las observaciones siguen al pie de cada hoja. Los intervalos largos conservan bloques de hasta 14 días. Solo cambia la presentación; no se modifican turnos ni registros guardados."
  ],
  "detailsEn": [
    "Continuous places areas below one another with a small gap and uses available page space. Page per area starts each area and date block on a fresh page; large areas may span multiple pages.",
    "Print scale offers 70%, 80%, 90%, 100%, 110% and 120%. Smaller scales reduce text, padding and row height; the document recalculates page breaks and moves content up. Choose a readable scale.",
    "Choose layout and scale in the options dialog, then confirm. Both use the same A4 landscape layout. Changing viewer zoom or print-dialog scale after a PDF is generated only shrinks its pages; it does not combine areas. Return to UnoMesa and generate again to repaginate.",
    "Dates repeat when tables continue, colors fill cells and observations remain at the bottom of every page. Long ranges keep blocks of up to 14 days. Only presentation changes; saved shifts and records stay unchanged."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Sesiones activas y dispositivos del equipo",
  "titleEn": "Active sessions and team devices",
  "text": "Revise y cierre sesiones abiertas sin bloquear permanentemente un dispositivo.",
  "textEn": "Review and end open sessions without permanently blocking a device.",
  "details": [
    "El administrador principal entra a Configuración → Seguridad → Sesiones activas. Mis sesiones muestra sus accesos; Equipo del restaurante muestra los de los usuarios activos invitados. Cada invitado encuentra sus propias sesiones junto a Verificación en dos pasos, en Configuración.",
    "Se muestran usuario, correo, navegador, sistema operativo aproximado, última actividad registrada y Esta sesión. Buscar filtra nombre, correo o dispositivo. Hay 50 resultados por página. Actualizar vuelve a consultar la lista; una sesión abierta no garantiza que la persona esté conectada en ese instante. Solo aparecen sesiones que todavía tienen acceso. La lista se actualiza cada minuto. En navegador, tras dos horas sin actividad la sesión caduca. En la app, el acceso puede recordarse hasta 30 días, sujeto a las políticas del servicio. Revocar o cerrar sesión mantiene su efecto inmediato en las consultas del servidor. Cerrar una pestaña sin cerrar sesión puede dejarla visible hasta que venza ese plazo; las sesiones vencidas no se acumulan al volver a ingresar.",
    "Cerrar sesión requiere confirmación. Cerrar mis demás sesiones conserva la actual y solo afecta a las suyas. El administrador principal también puede cerrar una sesión de un invitado de su restaurante. La sesión se cierra para esa cuenta en ese navegador, incluso si la misma sesión accede a otro restaurante. No da acceso a los datos de esos otros restaurantes.",
    "Las nuevas consultas y cambios se rechazan en el servidor al revocar. La pantalla abierta detecta el cierre al volver a ella o en la siguiente comprobación, aproximadamente un minuto; no puede retirar información ya vista o descargada. Puede volver a ingresar con contraseña y, si corresponde, código por email. Un administrador que quiera retirar acceso permanente debe desactivar al invitado en Usuarios.",
    "Los dispositivos se identifican por la sesión del navegador, no por número de serie. Varias pestañas pueden compartir sesión. Nunca se muestran contraseñas ni tokens. Los invitados no pueden ver ni cerrar sesiones de otros usuarios; soporte temporal tampoco obtiene ese permiso."
  ],
  "detailsEn": [
    "The primary administrator opens Settings → Security → Active sessions. My sessions shows their own access; Restaurant team shows active invited users. Each invited user finds their own sessions alongside Two-step verification in Settings.",
    "The list shows user, email, approximate browser and operating system, last recorded activity and This session. Search filters name, email or device. Results use 50-row pages. Refresh reloads the list; an open session does not prove the user is online right now. Only sessions that still have access are listed. The list refreshes every minute. After two hours without activity in UnoMesa, the session expires and you must sign in again. Closing a tab without signing out may leave it visible until that deadline; expired sessions do not accumulate when signing in again.",
    "End session requires confirmation. End my other sessions keeps the current session and affects only your own sessions. The primary administrator can also end a session of an invited restaurant user. This ends account access in that browser, including any other restaurant accessed through that same session. It does not expose those other restaurants’ data.",
    "After revocation, the server rejects new reads and changes. An open screen detects the closure when focused or on its next check, about one minute; information already viewed or downloaded cannot be recalled. Signing in again with a password and email code, when enabled, remains possible. To remove access permanently, deactivate the invited user in Users.",
    "Devices are identified by browser session, not hardware serial number. Tabs may share a session. Passwords and tokens are never displayed. Invited users cannot see or end other users’ sessions; temporary support does not receive that permission either."
  ],
  "adminOnly": false
},
{
  "tab": "quotes",
  "title": "Sincronización de cotizaciones y reservaciones vinculadas",
  "titleEn": "Linked quote and reservation synchronization",
  "text": "Al editar datos compartidos, el cambio se guarda en ambos registros vinculados.",
  "textEn": "Editing shared fields saves those changes to both linked records.",
  "details": [
    "Se sincronizan en ambas direcciones los campos que cambie: cliente registrado, nombre, teléfono, fecha del evento, hora, área e invitados. Por ejemplo, cambiar la fecha en la reservación también cambia la fecha de su cotización vinculada.",
    "Al vincular o guardar una cotización, su menú, subtotal, descuentos, propinas, total, anticipo, método de pago, saldo y notas internas también se copian a la reserva. El menú resume los productos y cantidades. El correo permanece en el cliente/cotización; la reserva usa el cliente asociado y su teléfono. Cambiar invitados no recalcula automáticamente cantidades de productos.",
    "Si recibe un anticipo, edite el importe y el método de pago en cualquiera de los dos registros y guarde una vez. Se actualizan en ambos y el saldo se recalcula con el total de la cotización. El menú, los descuentos y las notas internas se copian desde la cotización al guardar o vincular.",
    "Desvincular detiene la sincronización sin borrar registros. Las eliminaciones y restauraciones no copian datos; los registros en papelera no se sincronizan. Cancelar la reservación conserva el vínculo y la cotización sigue Convertida. Cambiar el estado no copia un estado equivalente al otro documento.",
    "Los cambios se guardan juntos en la base de datos, incluso si la otra pantalla está cerrada. Si la operación falla, no se guarda parcialmente. Si otro usuario está editando el mismo evento, revise el aviso de cambios recientes antes de guardar su borrador."
  ],
  "detailsEn": [
    "The fields you change synchronize in both directions: registered customer, name, phone, event date, time, area and guests. For example, changing the reservation date also changes the linked quote date.",
    "Linking or saving a quote also copies its menu, subtotal, discounts, tips, total, deposit, payment method, balance and internal notes to the reservation. The menu summarizes product names and quantities. Email remains on the customer/quote; the reservation uses the linked customer and phone. Changing guest count does not automatically recalculate product quantities.",
    "When you receive a deposit, edit the amount and payment method in either linked record and save once. Both records update and the balance is recalculated from the quote total. The menu, discounts and internal notes are copied from the quote when saved or linked.",
    "Unlinking stops synchronization without deleting records. Deletion and restoration do not copy data; trashed records do not synchronize. Cancelling a reservation preserves its link and the quote remains Converted. A status change does not copy an equivalent status to the other document.",
    "Changes are saved together in the database, even if the other screen is closed. If the operation fails, it does not save partially. If someone else is editing the same event, review the recent-changes notice before saving your draft."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Autorizar acceso temporal a soporte",
  "titleEn": "Authorize temporary support access",
  "text": "Configuración → Soporte permite autorizar al equipo de soporte de UnoMesa por 24 horas sin consumir usuarios del plan.",
  "textEn": "Settings → Support lets you authorize the UnoMesa support team for 24 hours without using a plan seat.",
  "details": [
    "Solo un administrador del restaurante puede autorizar o revocar. Describa el problema y elija Solo lectura o Ver y editar. Si ya existe una solicitud activa para este restaurante, revóquela primero. Puede haber solicitudes de distintos restaurantes al mismo tiempo.",
    "Solo lectura permite revisar los datos. Ver y editar permite corregir clientes, cotizaciones, reservaciones, horarios y configuración operativa. Soporte no administra usuarios, pagos, propiedad, eliminación de la cuenta ni vaciado de la papelera. Los permisos y módulos del plan siguen aplicando.",
    "El permiso vence automáticamente a las 24 horas. Revocar acceso bloquea nuevas consultas y cambios; una pantalla abierta se cierra al verificar de nuevo, como máximo cada 15 segundos mientras está activa. Los datos ya vistos o descargados no se pueden retirar.",
    "Se envía un correo de aviso a support@unomesa.com con el restaurante, el problema, permiso, vencimiento y enlace. El enlace identifica la solicitud, pero requiere la cuenta de soporte autorizada y contraseña más código por email. Si el aviso falla, la autorización sigue visible y puede reintentar el correo.",
    "La cuenta de soporte entra a su listado de solicitudes. Un enlace abre la solicitud específica después de iniciar sesión. Dentro del restaurante aparece un aviso con su nombre y un botón Volver a solicitudes; guarde los cambios antes de cambiar.",
    "Las autorizaciones, revocaciones, entradas y cambios se registran en Configuración → Seguridad. El cliente puede consultar allí el historial. Nunca comparta contraseñas ni códigos con soporte."
  ],
  "detailsEn": [
    "Only a restaurant administrator can authorize or revoke access. Describe the issue and choose View only or View and edit. Revoke an existing active request for this restaurant first. Requests from different restaurants can coexist.",
    "View only allows reviewing data. View and edit allows corrections to customers, quotes, reservations, schedules and operational settings. Support cannot manage users, payments, ownership, account deletion or emptying the trash. Plan permissions and modules still apply.",
    "Permission expires automatically after 24 hours. Revocation blocks new queries and changes; an open screen closes when rechecked, at most every 15 seconds while active. Data already viewed or downloaded cannot be withdrawn.",
    "An email to support@unomesa.com contains the restaurant, issue, permission, expiration and link. The link identifies the request but requires the authorized support account, password and email code. If notification fails, the authorization stays visible and you can retry sending the email.",
    "The support account opens its request list. A request link opens the specific request after sign-in. A visible banner identifies the restaurant and provides Back to requests; save changes before switching.",
    "Authorizations, revocations, entries and changes are recorded in Settings → Security. The customer can review history there. Never share passwords or security codes with support."
  ],
  "adminOnly": true
},
  {
    "tab": null,
    "title": "Buscar y navegar historiales grandes",
    "titleEn": "Search and browse large histories",
    "text": "Cotizaciones muestra 25 registros por página; Clientes y Reservaciones, hasta 50. Seguridad muestra 10 cambios o eliminaciones por página.",
    "textEn": "Quotes shows 25 records per page; Customers and Reservations show up to 50. Security shows 10 changes or deleted records per page.",
    "details": [
      "Use Anterior y Siguiente para recorrer los resultados. Cambiar búsqueda, fechas u orden vuelve a la primera página. Los listados no calculan un total de todo el historial en cada página, para responder más rápido. Seleccionar esta página solo selecciona sus registros visibles.",
      "En Reservaciones, Todas muestra totales de la página visible. Elija un día o un período para calcular personas, anticipos y reservaciones de ese filtro. La impresión y Excel siguen usando los filtros, dentro de sus límites de descarga.",
      "Los avisos de cotizaciones también tienen páginas de 25 registros; avance para consultar los demás. Las opciones de ordenar por evento, número o creación se aplican antes de dividir las páginas.",
      "Si otros miembros cambian registros mientras navega, los resultados pueden variar. Vuelva a la primera página o cambie el filtro para actualizar el recorrido. Buscar o avanzar de página no cambia los datos guardados. Los catálogos incluyen registros más allá de los primeros 1,000; si una lectura supera 10,000 filas o 20 MB, aparece un error en vez de una lista incompleta."
    ],
    "detailsEn": [
      "Use Previous and Next to browse results. Changing search, dates or sorting returns to the first page. Lists do not recount the entire history on every page, which improves response times. Select this page selects only visible records.",
      "In Reservations, All shows totals for the visible page. Choose a day or date range to calculate people, deposits and reservations for that filter. Print and Excel still use the filters, within their download limits.",
      "Quote reminders also use 25-row pages; move to the next page to view more. Event date, number and creation-date sorting apply before dividing results into pages.",
      "Results can change if teammates edit records while you browse. Return to the first page or change the filter to refresh the sequence. Searching or moving between pages does not change saved data. Catalogs include records beyond the first 1,000; if a read exceeds 10,000 rows or 20 MB, an error appears instead of an incomplete list."
    ],
    "adminOnly": false
  },
  {
  "tab": null,
  "title": "Inicio rápido: conozca UnoMesa en unos 5 minutos",
  "titleEn": "Quick start: discover UnoMesa in about 5 minutes",
  "text": "Un recorrido opcional para conocer las funciones principales. Usted decide cuándo empezar; no se abre automáticamente.",
  "textEn": "An optional tour of the main features. You decide when to start; it never opens automatically.",
  "details": [
    "En un restaurante nuevo aparece una invitación con Empezar inicio rápido y Omitir. Puede utilizar UnoMesa directamente sin seguir el recorrido. También está disponible para registros con Google.",
    "El recorrido abre reservas, plano de mesas, cotizaciones y clientes. Horarios y reportes aparecen solo cuando su plan y rol permiten consultarlos. Dedique unos 30–90 segundos a cada paso; no hay límite de tiempo.",
    "Ver módulo y Siguiente abren la pantalla correspondiente. Puede retroceder o continuar por su cuenta en cualquier momento. Si tiene un formulario sin guardar, se pide confirmar antes de navegar.",
    "No es obligatorio configurar empleados, menús ni crear registros para completar el recorrido. Prepare sus áreas, productos y equipo cuando los necesite desde Configuración, según sus permisos. El recorrido no crea ni modifica reservas, cotizaciones ni otros datos del restaurante.",
    "Omitir y Continuar por mi cuenta ocultan la invitación y guardan la preferencia en su cuenta para ese restaurante. Puede retomar el recorrido desde Ayuda → Inicio rápido. Cerrar con la X conserva el paso en este dispositivo.",
    "Finalizar inicio rápido guarda la finalización por usuario y restaurante y elimina tanto la tarjeta como el botón de Ayuda. La preferencia se recupera al entrar desde otro dispositivo. Las configuraciones rápidas completadas anteriormente también permanecen ocultas.",
    "Si falla el guardado, aparece un aviso para reintentar; no se da el recorrido por completado. Puede cerrar y seguir trabajando. Después de finalizar, Instructivo, Tutorial y Asistente UnoMesa siguen disponibles en Ayuda."
  ],
  "detailsEn": [
    "A new restaurant shows an invitation with Start quick tour and Skip. You can use UnoMesa immediately without taking the tour. Google registrations have the same option.",
    "The tour opens reservations, floor plans, quotes and customers. Schedules and reports appear only when your plan and role allow access. Spend about 30–90 seconds per step; there is no time limit.",
    "View module and Next open the corresponding screen. Go back or continue on your own at any time. Unsaved forms require confirmation before navigation.",
    "You do not need to set up employees or menus or create records to complete the tour. Prepare rooms, products and staff later in Settings, according to your permissions. The tour does not create or modify reservations, quotes or other restaurant records.",
    "Skip and Continue on my own hide the invitation and save the preference to your account for that restaurant. Resume through Help → Quick start. Closing with X keeps your step on this device.",
    "Finish quick start saves completion per user and restaurant and removes both the card and its Help button. The preference is retrieved when you sign in on another device. Previously completed quick setups remain hidden as well.",
    "If saving fails, a message lets you retry; the tour is not marked complete. You can close it and continue working. Guide, Tutorial and UnoMesa Assistant remain available under Help after completion."
  ],
  "adminOnly": false
},
  {
  "tab": null,
  "title": "Ayuda: instructivo, tutorial y Asistente UnoMesa",
  "titleEn": "Help: guide, tutorial and UnoMesa Assistant",
  "text": "Abra Ayuda en el menú lateral cuando necesite orientación.",
  "textEn": "Open Help in the sidebar whenever you need guidance.",
  "details": [
    "Ayuda reúne Inicio rápido (hasta completarlo), Instructivo con buscador, Tutorial guiado, Asistente UnoMesa, consejos, soporte y sugerencias. Abra o cierre esta sección para ahorrar espacio.",
    "Tutorial es un recorrido breve de hasta 7 pasos, adaptado al plan y rol. Instructivo permite buscar y filtrar por módulo; abra solo el tema que necesita. Ambos se abren cuando usted lo elige.",
    "El Asistente UnoMesa explica las funciones disponibles según su plan y rol; no ve ni modifica los datos de su restaurante. El instructivo y tutorial no consumen consultas de IA."
  ],
  "detailsEn": [
    "Help groups Quick start (until completed), the searchable Guide, guided Tutorial, UnoMesa Assistant, tips, support and suggestions. Expand or collapse it to save space.",
    "Tutorial is a short tour of up to 7 steps, adapted to your plan and role. Guide lets you search and filter by module; open only the topic you need. Both open when you choose.",
    "UnoMesa Assistant explains features according to your plan and role; it cannot see or change restaurant data. Guide and tutorial use no AI questions."
  ],
  "adminOnly": false
},
  {
    "tab": "schedules",
    "title": "Fechas, áreas y empleados fijos al desplazar horarios",
    "titleEn": "Frozen dates, areas and employees while scrolling schedules",
    "text": "Desplace la tabla de cada área para asignar horarios sin perder las referencias.",
    "textEn": "Scroll each area’s table to assign schedules without losing your place.",
    "details": [
      "Cada área tiene una tabla con desplazamiento horizontal y vertical. Al bajar dentro de ella permanecen visibles el nombre del área y las fechas; al moverla a los lados permanece visible la columna de empleados.",
      "En computadora use la barra de desplazamiento o el trackpad; en móviles deslice dentro de la tabla. Puede enfocar la tabla con el teclado y navegar sus controles. Los encabezados fijos no modifican las fechas ni los horarios guardados.",
      "PDF e impresión conservan su formato, colores claros y observaciones al pie de cada hoja.",
      "En el calendario del área, seleccione Ver seguido del nombre del mes para mostrar dos meses consecutivos, por ejemplo noviembre y diciembre. Con ambos visibles, Ir a seguido del mes avanza la vista."
    ],
    "detailsEn": [
      "Each area has a table that scrolls horizontally and vertically. The area name and dates stay visible while scrolling down inside it; the employee column stays visible while scrolling sideways.",
      "On a computer use the scrollbar or trackpad; on mobile swipe inside the table. You can focus the table with the keyboard and navigate its controls. Frozen headings do not change saved dates or assignments.",
      "PDF and print retain their layout, light colors and observations at the bottom of every page.",
      "In the area calendar, select View followed by the next month’s name to show two consecutive months, such as November and December. With both visible, Go to followed by the month name moves the view forward."
    ],
    "adminOnly": false
  },
  {
    "tab": "clients",
    "title": "Importar clientes desde Excel o CSV y descargar plantilla",
    "titleEn": "Import customers from Excel or CSV and download the template",
    "text": "En Clientes use Plantilla de clientes y luego Importar clientes. Revise las filas antes de confirmar.",
    "textEn": "In Customers use Customer template and then Import customers. Review the rows before confirming.",
    "details": [
      "Disponible para Administrador, Gerente y Operador en los planes que incluyen Clientes. Solo lectura no importa. Descargar la plantilla respeta el permiso de descargas Excel del equipo; el Administrador siempre puede descargarla.",
      "La primera hoja de la plantilla, Clientes, está vacía y tiene Nombre, Teléfono, Correo y Notas. Nombre es obligatorio, máximo 200 caracteres; los demás son opcionales. La segunda hoja contiene instrucciones y un ejemplo que no se importa. Se aceptan encabezados equivalentes en español o inglés.",
      "Mantenga los teléfonos como texto para conservar + y ceros iniciales; use el código de país de manera consistente. El sistema compara los dígitos del teléfono y el correo sin distinguir mayúsculas; no adivina códigos de país. Si no hay teléfono ni correo, compara el nombre. Un nombre igual con contactos diferentes puede representar otra persona.",
      "Seleccione un archivo XLSX, XLS o CSV, máximo 5 MB y 5,000 filas de datos. Solo se lee la primera hoja con encabezados en la fila 1. Se ignoran filas vacías. Use valores en lugar de fórmulas, correos válidos y notas de hasta 2,000 caracteres.",
      "La revisión muestra el número de fila, nombre, teléfono, correo, notas y resultado: Nuevo, Ya existe, En papelera, Repetido o Revisar. Use Mostrar para filtrar y avance entre páginas de 50 filas. Revisar explica el error que debe corregirse en el archivo. Cargar el archivo todavía no guarda clientes.",
      "Pulse Importar clientes nuevos para agregar únicamente las filas marcadas Nuevo. Se vuelve a comprobar si ya existen al guardar. Los duplicados del archivo o del restaurante se omiten y no se sobrescriben datos. Los clientes en papelera tampoco se restauran automáticamente: solicite al Administrador recuperarlos desde Seguridad.",
      "Al terminar verá Importado y los omitidos. Corrija errores en el archivo y vuelva a cargarlo. Si se interrumpe una importación, los lotes ya guardados se conservan y puede reintentar los pendientes; se revisan nuevamente para evitar duplicar los clientes ya importados. Mantenga abierta la pantalla durante el guardado.",
      "Importar solo crea fichas de clientes; no crea reservaciones, cotizaciones ni envía invitaciones o correos. Después puede buscar al cliente y seleccionarlo en los formularios habituales."
    ],
    "detailsEn": [
      "Available to Administrator, Manager and Operator on plans that include Customers. Read-only cannot import. Template downloads follow the team Excel download permission; Administrator can always download it.",
      "The first template sheet, Customers, is empty and includes Name, Phone, Email and Notes. Name is required, up to 200 characters; other fields are optional. The second sheet contains instructions and an example that is not imported. Equivalent Spanish or English headers are accepted.",
      "Keep phones as text to preserve + and leading zeroes; use the country code consistently. The system compares phone digits and case-insensitive email addresses; it does not infer country codes. With no phone or email, it compares the name. The same name with different contacts may represent another person.",
      "Choose XLSX, XLS or CSV, up to 5 MB and 5,000 data rows. Only the first sheet is read, with headers in row 1. Empty rows are ignored. Use values instead of formulas, valid emails and notes of up to 2,000 characters.",
      "The review shows the row number, name, phone, email, notes and result: New, Already exists, In trash, Duplicate or Review. Use Show to filter and navigate pages of 50 rows. Review explains what to fix in the file. Uploading the file does not save customers yet.",
      "Select Import new customers to add only New rows. Existing matches are checked again when saving. Duplicates in the file or restaurant are skipped and stored data is not overwritten. Customers in trash are not restored automatically: ask the Administrator to recover them from Security.",
      "After importing you will see Imported and skipped counts. Correct errors in the file and upload it again. If an import is interrupted, completed batches remain saved and you can retry pending rows; matches are checked again to avoid duplicating imported customers. Keep the screen open while saving.",
      "Import creates customer records only; it does not create reservations or quotes or send invitations or emails. Afterwards you can find and select the customer in the usual forms."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Observaciones al pie de cada hoja de horarios",
    "titleEn": "Observations at the bottom of every schedule page",
    "text": "En Horarios, pulse Imprimir o Descargar PDF para agregar observaciones.",
    "textEn": "In Schedules, select Print or Download PDF to add observations.",
    "details": [
      "Escriba indicaciones generales para el equipo antes de descargar el PDF o imprimir. Se repiten completas al pie de cada hoja, aunque se divida por áreas, rangos de fechas o cantidad de empleados.",
      "Las observaciones tienen espacio propio debajo de la tabla, separado del número de página. El documento sigue siendo A4 horizontal con colores claros de casilla y hasta 14 fechas por bloque. Las notas de cada empleado se mantienen en sus casillas.",
      "Se conservan como borrador de ese restaurante en la pestaña del navegador; no se comparten con otros usuarios ni se guardan como notas de empleados. Revise el borrador antes de cada impresión. Deje el campo vacío para imprimir sin observaciones; Excel no incluye este pie de página.",
      "Use hasta 1,000 caracteres y 12 líneas impresas. Si el texto excede el espacio permitido, UnoMesa pide reducirlo; no lo corta silenciosamente."
    ],
    "detailsEn": [
      "Enter general team instructions before downloading the PDF or printing. They repeat in full at the bottom of every page, including separate areas, date ranges and employee overflow pages.",
      "Observations have reserved space below the table, separate from the page number. The document remains landscape A4 with light cell colors and up to 14 dates per block. Individual employee notes remain in their cells.",
      "They remain a draft for that restaurant in the current browser tab; they are not shared with other users or saved as employee notes. Review the draft before each print. Leave the field empty to omit observations; Excel does not include this footer.",
      "Use up to 1,000 characters and 12 printed lines. If the text exceeds the allowed space, UnoMesa asks you to shorten it rather than silently cutting it off."
    ],
    "adminOnly": false
  },
  {
  "tab": "settings",
  "title": "Formato de hora: AM/PM o 24 horas en reservas, cotizaciones y horarios",
  "titleEn": "Time format: AM/PM or 24-hour time in reservations, quotes and schedules",
  "text": "El administrador elige Formato de hora en Configuración → General o junto a Turnos en Configuración → Horarios, y pulsa Guardar configuración.",
  "textEn": "The administrator chooses Time format in Settings → General or beside Shifts in Settings → Schedules, then selects Save settings.",
  "details": [
    "Seleccione 12 horas (AM/PM) o 24 horas. Es una preferencia para todo el restaurante; los invitados usan la misma. Sin configurar se conserva el formato de 24 horas. Los demás roles pueden pedir el cambio al administrador.",
    "En los campos de hora de reservaciones, cotizaciones, turnos e inicio y fin de comida seleccione hora y minutos. Con 12 horas seleccione también AM o PM; con 24 horas elija de 00 a 23. Borrar hora deja el campo vacío. 12:00 AM es medianoche (00:00); 12:00 PM es mediodía (12:00). Los turnos requieren completar Entrada y Salida con hora o texto.",
    "El mismo formato se aplica a las listas, avisos de coincidencias, vista previa y PDF de cotizaciones, impresión y Excel de reservaciones, y al calendario, selector de turnos, comidas, PDF, impresión y Excel de horarios. El texto libre conserva exactamente lo escrito. La plantilla de importación de reservas muestra el formato elegido y la importación acepta ambos formatos.",
    "Cambiar el formato no cambia las horas guardadas ni la zona horaria: 19:00 y 07:00 PM representan la misma hora. General y Horarios muestran la misma preferencia para todo el restaurante. Pulse Guardar configuración para aplicarla al equipo; Agregar turno guarda el turno, no esa preferencia. Descartar cambios conserva el formato anterior.",
    "Reportes usa el mismo formato de hora. La hora de creación y los cálculos que dependen de hoy usan la zona horaria del dispositivo; el país del restaurante no cambia esa zona."
  ],
  "detailsEn": [
    "Choose 12 hours (AM/PM) or 24 hours. This is a restaurant-wide preference shared by invited users. The default remains 24 hours. Other roles can ask the administrator to change it.",
    "In time fields for reservations, quotes, shifts and meal start and end, select hours and minutes. With 12-hour time also select AM or PM; with 24-hour time select 00 through 23. Clear time leaves the field empty. 12:00 AM is midnight (00:00); 12:00 PM is noon (12:00). Shifts require both Start and End to contain a time or text.",
    "The same format applies to lists, overlap alerts, quote previews and PDFs, reservation printing and Excel exports, and the schedule calendar, shift selector, meals, PDF, printing and Excel. Free text remains as entered. The reservation import template shows the chosen format and imports accept both formats.",
    "Changing the format does not change stored times or the time zone: 19:00 and 07:00 PM represent the same time. General and Schedules show the same restaurant-wide preference. Select Save settings to apply it to the team; Add shift saves the shift, not this preference. Discarding changes preserves the previous format.",
    "Reports uses the same hour format. Creation timestamps and calculations based on today use the device time zone; the restaurant country does not change that zone."
  ],
  "adminOnly": false
},
  {
  "tab": null,
  "title": "Comience aquí",
  "titleEn": "Start here",
  "text": "Recorra lo esencial en un tutorial breve y consulte los detalles cuando los necesite.",
  "textEn": "Explore the essentials in a short tutorial and consult details when needed.",
  "details": [
    "El tutorial tiene hasta 7 pasos según su plan y rol. Use el selector para saltar directamente a un paso.",
    "Anterior y Siguiente recorren los módulos. Ver instrucciones abre el instructivo del tema sin guardar registros.",
    "Puede cerrar el tutorial y volver desde Ayuda → Tutorial. Los formularios con cambios mantienen su confirmación antes de salir."
  ],
  "detailsEn": [
    "The tutorial has up to 7 steps based on your plan and role. Use the selector to jump directly to a step.",
    "Previous and Next move through modules. View instructions opens the topic guide without saving records.",
    "Close the tutorial and reopen it from Help → Tutorial. Forms with unsaved changes still ask before leaving."
  ],
  "adminOnly": false
},
  {
    "tab": "reservations",
    "title": "Áreas para eventos",
    "titleEn": "Event areas",
    "text": "Seleccione siempre un área configurada.",
    "textEn": "Always choose a configured area.",
    "details": [
      "Solicite al administrador, gerente u operador que agregue las áreas en Configuración → Reservaciones.",
      "Escriba en el buscador y seleccione la sugerencia. Las áreas de eventos son distintas de las áreas de empleados.",
      "El aviso de coincidencias compara área y horarios cercanos; revise la capacidad antes de confirmar."
    ],
    "detailsEn": [
      "Ask an administrator, manager or operator to add areas under Settings → Reservations.",
      "Type in the search field and select a suggestion. Event areas differ from employee areas.",
      "Overlap alerts compare areas and nearby times; review capacity before confirming."
    ],
    "adminOnly": false
  },
  {
    "tab": "clients",
    "title": "Clientes: registro y consulta",
    "titleEn": "Customers: registration and lookup",
    "text": "Evite volver a escribir los datos del cliente.",
    "textEn": "Avoid retyping customer details.",
    "details": [
      "Busque primero por nombre, teléfono o correo para identificar un registro existente.",
      "Use Nuevo para registrar un cliente y el lápiz para corregir una ficha existente.",
      "Use Importar clientes para cargar Excel o CSV y Plantilla de clientes para descargar el formato. Descargar Excel exporta los resultados existentes; son acciones distintas."
    ],
    "detailsEn": [
      "Search by name, phone or email first to find an existing record.",
      "Use New to register a customer and the pencil to correct an existing record.",
      "Use Import customers to upload Excel or CSV and Customer template to download the format. Download Excel exports existing results; these are separate actions."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Crear una cotización",
    "titleEn": "Create a quote",
    "text": "Prepare los datos del evento y el detalle comercial.",
    "textEn": "Prepare event details and the commercial proposal.",
    "details": [
      "En Nombre del cliente, escriba un nombre nuevo o busque y elija un cliente guardado en la misma casilla. Al elegirlo se completan teléfono y correo. Complete fecha del evento, hora, invitados y área.",
      "El área se elige de las sugerencias del buscador; debe estar configurada antes de guardar.",
      "La nota para el cliente y las observaciones internas tienen propósitos distintos. Revise la vista previa antes de compartir."
    ],
    "detailsEn": [
      "In Customer name, enter a new name or search and select a saved customer in the same field. Selecting a customer fills in phone and email. Enter the event date, time, guests and area.",
      "Choose the area from search suggestions; it must be configured before saving.",
      "The customer note and internal notes serve different purposes. Review the preview before sharing."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Productos y líneas",
    "titleEn": "Products and line items",
    "text": "Busque y ajuste productos dentro de la cotización.",
    "textEn": "Search and adjust products within the quote.",
    "details": [
      "Escriba en Producto para buscar el catálogo y seleccione una sugerencia, o escriba un concepto manual.",
      "Ajuste descripción, cantidad y precio de cada línea. Agregar línea crea otra fila editable.",
      "Puede eliminar cualquier fila, llena o vacía. Para guardar debe quedar al menos un concepto válido."
    ],
    "detailsEn": [
      "Type in Product to search the catalog and select a suggestion, or enter a manual item.",
      "Adjust each description, quantity and price. Add line creates another editable row.",
      "You can remove any row, filled or empty. Keep at least one valid item to save."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Totales y anticipos",
    "titleEn": "Totals and deposits",
    "text": "Revise los montos antes de guardar.",
    "textEn": "Check amounts before saving.",
    "details": [
      "Cantidad y precio determinan el importe de cada línea. Revise descuentos, ajustes y propina.",
      "Registre el anticipo y su método de pago; compruebe el saldo calculado.",
      "Verifique qué campos están visibles en el documento. Ocultar un anticipo no elimina el importe guardado."
    ],
    "detailsEn": [
      "Quantity and price determine each line amount. Review discounts, adjustments and tips.",
      "Enter the deposit and payment method, then check the calculated balance.",
      "Check which fields appear in the document. Hiding a deposit does not delete its saved amount."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Guardar, editar y PDF",
    "titleEn": "Save, edit and PDF",
    "text": "Compruebe el documento que recibirá el cliente.",
    "textEn": "Check the document your customer will receive.",
    "details": [
      "Guarde y espere la confirmación antes de volver a intentarlo. Use Editar para cambiar una cotización existente.",
      "Abra Ver para revisar el diseño, logo, textos y montos. Descargue PDF o use Imprimir.",
      "El PDF usa A4. En el teléfono puede guardarlo o compartirlo desde el visor del dispositivo."
    ],
    "detailsEn": [
      "Save and wait for confirmation before retrying. Use Edit to change an existing quote.",
      "Open View to check the layout, logo, wording and amounts. Download PDF or choose Print.",
      "The PDF uses A4. On your phone, save or share it from the device viewer."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Avisos y estados",
    "titleEn": "Reminders and statuses",
    "text": "Dé seguimiento desde cinco días antes del evento.",
    "textEn": "Follow up from five days before the event.",
    "details": [
      "Contactar aparece desde 5 días antes hasta el día del evento. El aviso incluye nombre, número y fecha.",
      "Quitar aviso lo oculta para el equipo y conserva la cotización. Ver avisos ocultos permite mostrarlo otra vez.",
      "Si cambia la fecha, el aviso se reactiva. Pasada la fecha sin confirmar se muestra No realizada; las confirmadas conservan su estado."
    ],
    "detailsEn": [
      "Contact appears from 5 days before through the event day. The reminder includes customer, number and date.",
      "Dismiss reminder hides it for the team and keeps the quote. View hidden reminders lets you restore it.",
      "Changing the date reactivates the reminder. After an unconfirmed event date, Not held appears; confirmed quotes keep their status."
    ],
    "adminOnly": false
  },
  {
  "tab": "quotes",
  "title": "Convertir en reserva",
  "titleEn": "Convert to a reservation",
  "text": "Conserve la relación entre cotización y evento.",
  "textEn": "Keep the quote and event linked.",
  "details": [
    "Abra la cotización y elija Convertir en reserva cuando el cliente confirme.",
    "Revise fecha, hora, área, invitados y anticipo en la reserva creada; queda confirmada.",
    "Al seleccionar para borrar una cotización vinculada aparece un aviso: primero elimine la reservación o desvincule la cotización. Desvincular requiere confirmación y conserva ambos registros; la cotización vuelve a Pendiente.",
    "Al completar la conversión se abre la reservación recién creada en Reservaciones, en su fecha y resaltada. Ver todas las reservaciones vuelve al listado."
  ],
  "detailsEn": [
    "Open the quote and choose Convert to reservation when the customer confirms.",
    "Check the date, time, area, guests and deposit in the new confirmed reservation.",
    "Selecting a linked quote for deletion shows a warning: first delete the reservation or unlink the quote. Unlinking requires confirmation and keeps both records; the quote returns to Pending.",
    "After conversion, Reservations opens the newly created reservation on its date and highlights it. View all reservations returns to the list."
  ],
  "adminOnly": false
},
  {
    "tab": "reservations",
    "title": "Gestionar reservaciones",
    "titleEn": "Manage reservations",
    "text": "Consulte el día correcto y mantenga los estados al día.",
    "textEn": "Check the right day and keep statuses current.",
    "details": [
      "Use Hoy, fecha única o rango y el buscador para encontrar el evento.",
      "Revise nombre, invitados, fecha, hora y área antes de guardar o confirmar.",
      "El teléfono guardado en la reservación aparece debajo del nombre del cliente en el listado, sin abrir el formulario. Si está vacío, verá Sin teléfono; puede agregarlo al editar la reservación.",
      "Puede consultar la cotización vinculada y registrar anticipos. Cancelar un evento es distinto de enviarlo a la papelera.",
      "En una reserva guardada sin cotización, Crear cotización abre un borrador con cliente, teléfono, fecha, hora, área, invitados, menú, anticipo y observaciones. Complete productos y precios; cancelar el borrador no crea una cotización.",
      "Vincular a cotización permite buscar por número, cliente, teléfono o área entre cotizaciones de esta sucursal sin reserva vinculada, de cualquier estado. Al confirmar, la cotización actualiza datos y mesas de la misma reserva: queda Confirmada y la cotización Convertida. Incluso una reserva cancelada se puede vincular; el aviso explica que quedará confirmada. El botón desaparece cuando ya tiene cotización. Administrador, gerente y operador pueden hacerlo; solo lectura no."
    ],
    "detailsEn": [
      "Use Today, a single date or a range and search to find the event.",
      "Check the name, guests, date, time and area before saving or confirming.",
      "The phone saved with the reservation appears below the customer name in the list, without opening the form. An empty number shows No phone; add it by editing the reservation.",
      "View the linked quote and record deposits. Canceling an event differs from moving it to trash.",
      "On a saved reservation without a quote, Create quote opens a draft with the customer, phone, date, time, area, guests, menu, deposit and notes. Complete products and prices; canceling the draft creates no quote.",
      "Link quote searches by number, customer, phone or area among quotes in this location without a linked reservation, regardless of status. On confirmation, quote data and tables update the same reservation: it becomes Confirmed and the quote Converted. Canceled reservations can also be linked; the notice explains they will be confirmed. The button disappears once linked. Administrators, managers and operators can do this; read-only users cannot."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Preparar empleados y turnos",
    "titleEn": "Set up employees and shifts",
    "text": "Organice los catálogos antes de asignar días.",
    "textEn": "Set up your catalogs before assigning days.",
    "details": [
      "En Configuración, registre áreas de empleados, empleados y turnos con entrada, salida y comida. Al editar un empleado, elija Activo o Inactivo y guarde. Los inactivos quedan fuera de la programación, conservan su historial en reportes y pueden reactivarse desde el mismo listado.",
      "Seleccione el mes y año que desea organizar. Busque los empleados por área.",
      "Intermediate y Advanced incluyen horarios. La cantidad de empleados no equivale a usuarios con acceso a UnoMesa."
    ],
    "detailsEn": [
      "In Settings, add employee areas, employees and shifts with start, end and meal times. When editing an employee, choose Active or Inactive and save. Inactive employees are hidden from scheduling, retain their history in reports and can be reactivated from the same list.",
      "Select the month and year you want to organize. Find employees by area.",
      "Intermediate and Advanced include schedules. Employee records are different from users who can sign in to UnoMesa."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Asignaciones y colores",
    "titleEn": "Assignments and colors",
    "text": "Haga legible el horario del equipo.",
    "textEn": "Make team schedules easy to read.",
    "details": [
      "Abra el panel de asignación: aparece al costado en pantallas grandes y se despliega en móviles. Busque y seleccione empleados y una fecha o rango.",
      "Seleccione un tono claro en Color de casilla. Auto usa el color del tipo de asignación.",
      "Complete comida y notas cuando corresponda y guarde. Para modificar una asignación, pulse su casilla."
    ],
    "detailsEn": [
      "Open the assignment panel: it sits beside the calendar on wide screens and expands on mobile. Search and select employees and a date or range.",
      "Choose a light shade under Cell color. Auto uses the assignment type color.",
      "Complete meal times and notes where relevant, then save. Click a cell to edit an assignment."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Copiar e imprimir horarios",
    "titleEn": "Copy and print schedules",
    "text": "Ahorre tiempo sin perder la revisión final.",
    "textEn": "Save time while keeping a final review.",
    "details": [
      "Para copiar sin arrastrar, toque una casilla, elija otros empleados o fechas y guarde. También puede copiar el mes anterior; generar automáticamente usa los 15 días anteriores a la primera fecha pendiente del mes y pide confirmación antes de completarlo.",
      "Revise fechas y empleados antes de guardar cambios masivos o borrar un período.",
      "Seleccione rango y áreas; use Descargar PDF o Imprimir. Ambos usan el mismo PDF A4 horizontal y el color cubre la casilla completa."
    ],
    "detailsEn": [
      "To copy without dragging, tap a cell, choose other employees or dates and save. You can also copy the previous month; automatic generation uses the 15 days before the month’s first empty date and asks for confirmation before completing it.",
      "Review dates and employees before saving bulk changes or deleting a period.",
      "Choose range and areas, then Download PDF or Print. Both use the same landscape A4 PDF and color fills the entire cell."
    ],
    "adminOnly": false
  },
  {
    "tab": "reports",
    "title": "Reportes de Advanced",
    "titleEn": "Advanced reports",
    "text": "Analice resultados dentro del período seleccionado.",
    "textEn": "Analyze results within your chosen period.",
    "details": [
      "Seleccione el reporte, el rango de fechas y el filtro de búsqueda. Los reportes requieren Advanced y rol administrador.",
      "Revise cotizaciones aprobadas, conversión, anticipos, saldos, clientes frecuentes y horas programadas.",
      "El valor de cotizaciones aprobadas no equivale por sí solo a dinero cobrado. Compare anticipos y saldos para interpretar el resultado."
    ],
    "detailsEn": [
      "Choose the report, date range and search filter. Reports require Advanced and an administrator role.",
      "Review approved quotes, conversion, deposits, balances, frequent customers and scheduled hours.",
      "Approved quote value does not by itself equal money collected. Compare deposits and balances to interpret results."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Configuración en pocas acciones",
    "titleEn": "Settings in a few steps",
    "text": "Elija una sección, ajuste sus opciones y guarde.",
    "textEn": "Choose a section, adjust its options and save.",
    "details": [
      "Restaurante reúne General, Reservaciones, Cotizaciones y Horarios según su plan. Equipo y acceso reúne usuarios y seguridad. Cuenta y ayuda reúne su cuenta, suscripción y soporte según sus permisos.",
      "Los encabezados agrupan opciones relacionadas. Abra solo los apartados adicionales que necesite, como los campos del documento o cobros adicionales. Plegarlos no borra lo que escribió.",
      "Campos del formulario de reservación y Campos del formulario de cotización permiten activar u ocultar datos opcionales sin borrarlos. No hay que desplegar Datos adicionales; los campos activados quedan a la vista.",
      "Guardar cambios aplica la configuración. Las áreas, empleados, turnos y productos tienen sus propios botones Agregar o Guardar cambios."
    ],
    "detailsEn": [
      "Restaurant groups General, Reservations, Quotes and Schedules according to your plan. Team & access groups users and security. Account & help groups your account, subscription and support according to your permissions.",
      "Headings group related options. Open only the extra sections you need, such as document fields or additional charges. Collapsing them does not erase your draft.",
      "Reservation form fields and Quote form fields let you show or hide optional data without erasing it. There is no Additional details section; enabled fields are visible directly.",
      "Save changes applies the settings. Areas, employees, shifts and products have their own Add or Save changes buttons."
    ],
    "adminOnly": false
  },
  {
    "tab": "settings",
    "title": "Usuarios y permisos",
    "titleEn": "Users and permissions",
    "text": "Dé a cada persona el acceso que necesita.",
    "textEn": "Give each person the access they need.",
    "details": [
      "El administrador invita desde Configuración → Usuarios y accesos. En Sucursales permitidas se elige el rol; solo el propietario principal puede asignar varios locales. Los usuarios activos e invitados cuentan para el límite de cada sucursal.",
      "Basic admite 1 usuario; Intermediate 5; Advanced 15, incluido el administrador.",
      "Reenviar una invitación invalida el enlace anterior. El administrador también controla las descargas de Excel del equipo."
    ],
    "detailsEn": [
      "The administrator invites users under Settings → Users and access. Allowed locations contains each role; only the primary owner can assign multiple locations. Active and invited users count toward each location’s limit.",
      "Basic allows 1 user, Intermediate 5 and Advanced 15, including the administrator.",
      "Resending an invitation invalidates the old link. The administrator also controls team Excel downloads."
    ],
    "adminOnly": true
  },
  {
  "tab": "settings",
  "title": "Verificación en dos pasos",
  "titleEn": "Two-step verification",
  "text": "Proteja su cuenta de manera individual.",
  "textEn": "Protect your individual account.",
  "details": [
    "Abra Configuración → Verificación en dos pasos y elija Activar. Es opcional para cada usuario.",
    "Solicite el código enviado al correo de su cuenta e introduzca sus 6 dígitos para confirmar. Vence en 10 minutos.",
    "Conserve acceso a su correo. Cada código se usa una vez; para desactivar la protección debe confirmar otro código por email.",
    "En cuentas normales también funciona al ingresar con Google: si la verificación de UnoMesa está activada, debe completar su código por email. Es una protección de UnoMesa independiente de la verificación de Google."
  ],
  "detailsEn": [
    "Open Settings → Two-step verification and choose Enable. It is optional for each user.",
    "Request the code sent to your account email and enter its 6 digits to confirm. It expires in 10 minutes.",
    "Keep access to your email. Each code is single-use; disabling protection requires another email code.",
    "For ordinary accounts it also works with Google sign-in: if UnoMesa verification is enabled, complete its email code. This is UnoMesa protection, separate from Google verification."
  ],
  "adminOnly": false
},
  {
    "tab": "settings",
    "title": "Planes y pagos",
    "titleEn": "Plans and billing",
    "text": "Elija el plan por funciones y tamaño de equipo.",
    "textEn": "Choose a plan by features and team size.",
    "details": [
      `Precios de catálogo de la web en USD por restaurante: ${PLANS.map(plan => `${plan.name}: US$${plan.monthly} al mes o US$${plan.annual} al año`).join("; ")}. Antes de impuestos aplicables. En las apps, consulte el precio final en la tienda.`,
      "En la web, el pago anual se cobra en un solo pago y cubre 12 meses por el precio de 10 mensualidades. Una suscripción existente puede conservar una tarifa anterior; revise su importe real en Gestionar suscripción. Los cambios confirmados usan el precio vigente del plan elegido.",
      "La prueba dura 10 días sin tarjeta. Basic incluye clientes, cotizaciones y reservas; Intermediate añade empleados y horarios.",
      "Advanced añade reportes completos. Solo el propietario administra pagos y cambios de plan desde Suscripción.",
      "Antes de bajar de plan, ajuste los usuarios activos e invitados al nuevo límite. Los restaurantes con acceso sin vencimiento conservan su exención."
    ],
    "detailsEn": [
      `Web catalog prices in USD per restaurant: ${PLANS.map(plan => `${plan.name}: US$${plan.monthly} per month or US$${plan.annual} per year`).join("; ")}. Before applicable taxes. In the apps, check the final price in the store.`,
      "On the website, annual billing is one payment covering 12 months for the price of 10 monthly payments. An existing subscription may retain an earlier price; check your actual amount under Manage subscription. Confirmed changes use the selected plan's current price.",
      "The trial lasts 10 days without a card. Basic includes customers, quotes and reservations; Intermediate adds employees and schedules.",
      "Advanced adds full reports. Only the owner manages billing and plan changes under Subscription.",
      "Before downgrading, bring active and invited users within the new limit. Restaurants with non-expiring access retain their exemption."
    ],
    "adminOnly": true
  },
  {
    "tab": null,
    "title": "Exportar y revisar",
    "titleEn": "Export and review",
    "text": "Compruebe el alcance antes de compartir.",
    "textEn": "Check the scope before sharing.",
    "details": [
      "Las exportaciones e impresiones utilizan los filtros o rangos indicados en cada módulo.",
      "PDF, impresión y Excel cumplen funciones distintas; revise el archivo antes de enviarlo al cliente.",
      "Si una descarga está bloqueada, consulte al administrador sobre su permiso de Excel.",
      "Las descargas de clientes, reservaciones, reportes y respaldos preparados en el navegador admiten hasta 10,000 registros y 20 MB de datos por operación. Las listas impresas de clientes, reservas y reportes admiten hasta 2,000 registros. Si supera el límite no se descarga una copia incompleta: reduzca las fechas o la búsqueda. Estos límites no restringen lo que guarda el restaurante.",
      "La lectura de horarios por rango admite hasta 10,000 asignaciones y 20 MB por operación. Divida rangos largos antes de descargar PDF, Excel o imprimir. Para respaldos completos que superen estos tamaños, contacte a soporte por email."
    ],
    "detailsEn": [
      "Exports and printouts use the filters or ranges shown in each module.",
      "PDF, printing and Excel serve different purposes; review the file before sending it to a customer.",
      "If a download is blocked, ask the administrator about your Excel permission.",
      "Customer, reservation, report and backup downloads prepared in the browser allow up to 10,000 records and 20 MB of data per operation. Printed customer, reservation and report lists allow up to 2,000 records. Exceeding a limit does not download an incomplete copy: narrow the dates or search. These limits do not restrict what your restaurant can store.",
      "Schedule date-range reads allow up to 10,000 assignments and 20 MB per operation. Split long ranges before downloading PDF or Excel or printing. For full backups exceeding these sizes, contact support by email."
    ],
    "adminOnly": false
  },
  {
    "tab": null,
    "title": "Ayuda y solución de dudas",
    "titleEn": "Help and troubleshooting",
    "text": "Sepa qué revisar cuando algo no sale como espera.",
    "textEn": "Know what to check when something is unexpected.",
    "details": [
      "Si falta una función, revise su plan, rol y permisos con el administrador.",
      "Si falla una operación, revise conexión, campos requeridos y mensajes antes de repetirla. Compruebe si ya quedó guardada.",
      "Puede reabrir este tutorial o consultar Instructivo. Para soporte, envíe por email el módulo, lo que intentó y una captura sin contraseñas ni códigos de seguridad."
    ],
    "detailsEn": [
      "If a feature is missing, check your plan, role and permissions with the administrator.",
      "If an action fails, check your connection, required fields and messages before retrying. Check whether it already saved.",
      "Reopen this tutorial or read the Guide. For support, email the module, what you tried and a screenshot without passwords or security codes."
    ],
    "adminOnly": false
  },
  {
    "tab": null,
    "title": "Asistente UnoMesa",
    "titleEn": "UnoMesa Assistant",
    "text": "Resuelva dudas de uso con el tutorial y la ayuda de IA.",
    "textEn": "Resolve usage questions with the tutorial and AI help.",
    "details": [
      "Abra Asistente UnoMesa y escriba una pregunta concreta sobre el uso de la aplicación. El tutorial sigue disponible sin límite.",
      "Cada restaurante comparte 50 solicitudes al mes, renovadas el día 1 a las 00:00 UTC. Los intentos aceptados cuentan aunque no se obtenga respuesta.",
      "OpenAI procesa los mensajes del chat. No incluya información privada ni contraseñas. El asistente no lee sus registros ni guarda cambios y puede equivocarse."
    ],
    "detailsEn": [
      "Open UnoMesa Assistant and ask a specific question about using the app. The tutorial remains unlimited.",
      "Each restaurant shares 50 requests per month, resetting on day 1 at 00:00 UTC. Accepted attempts count even if no answer is received.",
      "OpenAI processes chat messages. Do not include private information or passwords. The assistant does not read your records or save changes and may make mistakes."
    ],
    "adminOnly": false
  },
  {
    "tab": null,
    "title": "Botones, iconos y cambios sin guardar",
    "titleEn": "Buttons, icons and unsaved changes",
    "text": "Identifique las acciones comunes.",
    "textEn": "Identify common actions.",
    "details": [
      "Nuevo abre un formulario; el lápiz Editar abre un registro existente. Guardar confirma los cambios; cerrar puede pedir descartar el borrador.",
      "Ver abre el documento; Imprimir abre la salida de impresión. PDF descarga la cotización y Excel exporta datos cuando tiene permiso.",
      "La papelera pide confirmación. Seleccionar esta página marca solo los registros visibles; revise la selección antes de borrar.",
      "Un botón ausente o desactivado puede depender del rol, plan, estado del registro o una operación en curso. El asistente no conoce su pantalla exacta."
    ],
    "detailsEn": [
      "New opens a form; the Edit pencil opens an existing record. Save confirms changes; closing may ask you to discard a draft.",
      "View opens the document; Print opens printable output. PDF downloads a quote and Excel exports data when permitted.",
      "The trash action asks for confirmation. Select this page marks visible records only; review the selection before deleting.",
      "An absent or disabled button may depend on role, plan, record status or an operation in progress. The assistant cannot see your exact screen."
    ],
    "adminOnly": false
  },
  {
    "tab": "settings",
    "title": "Nombre, dirección, teléfono y correo del negocio",
    "titleEn": "Business name, address, phone and email",
    "text": "Configuración → General reúne la identidad del restaurante.",
    "textEn": "Settings → General contains restaurant identity.",
    "details": [
      "Edite nombre, teléfono, país, dirección y correo del negocio; guarde esta sección para aplicar los cambios.",
      "La dirección y el correo del negocio aparecen en la cotización. Este correo de presentación no cambia su correo de acceso ni configura el envío SMTP.",
      "Para cambiar su correo de inicio de sesión use Configuración → Cuenta. Para el envío de códigos, la configuración técnica corresponde al responsable del servicio."
    ],
    "detailsEn": [
      "Edit name, phone, country, address and business email; save this section to apply changes.",
      "The business address and email appear on quotes. This display email does not change your login email or configure SMTP sending.",
      "To change your login email use Settings → Account. Security-code delivery is configured by the service administrator."
    ],
    "adminOnly": true
  },
  {
  "tab": "settings",
  "title": "Logo del restaurante",
  "titleEn": "Restaurant logo",
  "text": "Configuración → General permite subir o quitar el logo.",
  "textEn": "Settings → General lets you upload or remove the logo.",
  "details": [
    "Use el control de carga para elegir una imagen y revise el resultado antes de guardar.",
    "El logo se utiliza en la interfaz y las cotizaciones. Prefiera una imagen legible y con fondo transparente si su diseño lo necesita.",
    "Si el logo no se ve en un documento, compruebe que guardó General y abra de nuevo la vista previa. No sustituya datos ni vuelva a crear la cotización para cambiar el logo.",
    "Para dejarlo vacío, pulse Quitar imagen y luego Guardar cambios arriba o Guardar configuración abajo. Quitar imagen cambia el borrador; guardar confirma que el restaurante quede sin logo."
  ],
  "detailsEn": [
    "Use the upload control to choose an image and review it before saving.",
    "The logo is used in the interface and quotes. Prefer a legible image with a transparent background when appropriate.",
    "If a document does not show it, confirm General was saved and reopen the preview. Do not recreate the quote just to change its logo.",
    "To leave it empty, select Remove image, then Save changes at the top or Save settings at the bottom. Remove image edits the draft; saving confirms that the restaurant has no logo."
  ],
  "adminOnly": true
},
  {
    "tab": null,
    "title": "Idioma, moneda y modo oscuro",
    "titleEn": "Language, currency and dark mode",
    "text": "La aplicación admite español e inglés.",
    "textEn": "The application supports Spanish and English.",
    "details": [
      "Use el selector de idioma para cambiar la interfaz. La preferencia manual tiene prioridad sobre la detección inicial.",
      "El administrador cambia idioma y moneda del negocio en Configuración → General. Las monedas disponibles son GTQ, USD y MXN; seleccionar moneda no equivale a convertir importes mediante un tipo de cambio.",
      "En la app iOS o Android, abra Más → Apariencia → Cambiar para alternar entre claro y oscuro. La elección se recuerda en este dispositivo. El control está dentro del menú y no flota sobre los botones del módulo. En la web se conserva el botón de tema. El documento de cotización mantiene su presentación para imprimir, independiente del tema oscuro."
    ],
    "detailsEn": [
      "Use the language selector to change the interface. A manual preference takes priority over initial detection.",
      "The administrator changes the business language and currency in Settings → General. Available currencies are GTQ, USD and MXN; choosing one does not perform exchange-rate conversion.",
      "In the iOS or Android app, open More → Appearance → Change to switch between light and dark. The choice is remembered on this device. The control stays inside the menu instead of floating over module buttons. The web keeps its theme button. Quote documents keep their print presentation independently of dark mode."
    ],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Cambiar la fecha entre Listado y Mapa de reservaciones",
    "titleEn": "Change the date between the reservation list and map",
    "text": "Reservaciones permite consultar el calendario por fecha.",
    "textEn": "Reservations lets you browse the calendar by date.",
    "details": [
      "La fecha siempre aparece arriba de Hoy, Anterior y Siguiente. De–a conserva esa casilla como Desde y agrega únicamente Hasta a su lado. Una fecha vuelve a mostrar una sola casilla. Las flechas recorren días, Hoy vuelve al día actual y Todas muestra todas las fechas.",
      "Escriba cliente, área o menú en el buscador. Si no aparece una reserva, revise tanto la búsqueda como las fechas.",
      "La paginación muestra hasta 50 registros por página. Seleccionar esta página no selecciona todos los resultados de otras páginas.",
      "Listado y Mapa comparten el día seleccionado. Si consulta un rango en Listado, el Mapa abre en el primer día del rango. Si elige otra fecha en el mapa, verá ese día al volver al listado."
    ],
    "detailsEn": [
      "The date always appears above Today, Previous and Next. From–to keeps that field as From and adds only To beside it. One date returns to a single field. Arrows move between days, Today returns to the current day and All shows all dates.",
      "Search by customer, area or menu. If a reservation is missing, check both the search and date filters.",
      "Pagination shows up to 50 records per page. Select this page does not select results on other pages.",
      "List and Map share the selected day. From a date range in List, Map opens on the first day of the range. If you choose another day on the map, the list shows that day when you return."
    ],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Formulario de reservación: cliente y evento",
    "titleEn": "Reservation form: customer and event",
    "text": "Abra Reservaciones → Nuevo o el lápiz de una reserva.",
    "textEn": "Open Reservations → New or a reservation pencil.",
    "details": [
      "Nombre del cliente permite escribir un nombre nuevo o buscar por nombre, teléfono o correo en una sola casilla. Elija una sugerencia para vincular al cliente guardado y completar su teléfono. Revise fecha, hora, área e invitados antes de guardar.",
      "Escriba en Área y seleccione una sugerencia válida del catálogo. Escribir texto sin seleccionar no crea un área.",
      "Complete menú y observaciones según corresponda. Seleccione el estado y guarde; cerrar sin guardar no confirma la reserva."
    ],
    "detailsEn": [
      "Customer name lets you enter a new name or search by name, phone or email in one field. Choose a suggestion to link a saved customer and fill in their phone. Check date, time, area and guests before saving.",
      "Type in Area and choose a valid catalog suggestion. Typing alone does not create an area.",
      "Complete menu and observations as appropriate. Choose a status and save; closing without saving does not confirm the reservation."
    ],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Anticipos y métodos de pago de reservaciones",
    "titleEn": "Reservation deposits and payment methods",
    "text": "Registre el anticipo recibido en el formulario de reservación.",
    "textEn": "Record the received deposit in the reservation form.",
    "details": [
      "Anticipo es un importe monetario. Método de pago identifica cómo se recibió; no procesa un cobro bancario.",
      "Si no ve estos campos, el administrador debe revisar Configuración → Reservaciones → Mostrar anticipos en el formulario de reservación.",
      "El encabezado de totales y la lista tienen controles de visibilidad separados. Ocultar una columna no sustituye la edición de un importe.",
      "Si hay una cotización vinculada, guardar el anticipo o cambiar su método aquí actualiza ambos registros. También funciona desde Cotizaciones. Una reserva independiente conserva su propio anticipo."
    ],
    "detailsEn": [
      "Deposit is a monetary amount. Payment method records how it was received; it does not charge a bank card.",
      "If these fields are absent, the administrator should check Settings → Reservations → Show deposits in reservation form.",
      "Header totals and list columns have separate visibility controls. Hiding a column is not the same as editing an amount.",
      "For a linked quote, saving the deposit or changing its payment method here updates both records. This also works from Quotes. A standalone reservation keeps its own deposit."
    ],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Estados y cruces de reservaciones",
    "titleEn": "Reservation statuses and overlaps",
    "text": "Pendiente, Confirmada y Cancelada distinguen el seguimiento.",
    "textEn": "Pending, Confirmed and Canceled distinguish follow-up states.",
    "details": [
      "Cambie el estado al editar y guarde. Cancelada se identifica en rojo; cancelar conserva el registro y no equivale a enviarlo a la papelera.",
      "El aviso de posibles cruces incluye reservas pendientes y confirmadas del mismo día y área. El margen antes y después usa la duración predeterminada guardada por el restaurante; sin configuración, usa tres horas. El aviso muestra el margen aplicado, cliente, área, hora, personas y estado. Revise el evento existente antes de confirmar otro. Guardar de todos modos permite el cruce horario de las mesas seleccionadas para ese guardado, sin quitar la otra reserva; Revisar conserva el borrador. La confirmación de cruces de mesas requiere SQL 45 en el proyecto Supabase conectado a UnoMesa.",
      "Al guardar con mesas asignadas se comprueba el horario según la duración de la reserva. Una reserva de seis horas ocupa sus mesas durante ese período. Si ambas reservas tienen mesas distintas identificadas, el aviso de cercanía descarta esa coincidencia. Con asignaciones incompletas, revise el aviso por área."
    ],
    "detailsEn": [
      "Edit the status and save. Canceled appears in red; cancellation keeps the record and is different from moving it to trash.",
      "Potential overlap warnings include pending and confirmed reservations in the same area and day. The window before and after uses the restaurant’s saved default duration, or three hours if none is configured. The warning shows the applied window, customer, area, time, guests and status. Review the existing event before confirming another. Save anyway permits overlapping selected tables for that save without removing the other reservation; Review keeps the draft. Confirming table overlaps requires SQL 45 in the Supabase project connected to UnoMesa.",
      "Saving with assigned tables checks occupancy using the reservation duration. A six-hour reservation occupies its tables for that period. When both reservations have known, disjoint tables, the nearby warning omits that match. Review the area warning if assignments are incomplete."
    ],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Descargar PDF e imprimir reservas",
    "titleEn": "Download PDF and print reservations",
    "text": "Imprimir abre las opciones; Más opciones reúne PDF, Excel, plantilla e importación.",
    "textEn": "Print opens output choices; More options groups PDF, Excel, template and import tools.",
    "details": [
      "Primero seleccione fechas y búsqueda. Al pulsar Imprimir aparece un diálogo para elegir Todo: reservaciones y resumen, Solo reservaciones o Solo resumen. Después confirme Imprimir.",
      "Más opciones → Descargar PDF abre las mismas opciones y descarga un archivo A4 horizontal. Tanto PDF como impresión incluyen todos los resultados del filtro, también los de otras páginas. Los documentos con reservaciones tienen una columna Teléfono separada del cliente; conserva el código de país y muestra un guion cuando no hay teléfono guardado. Mantienen la visibilidad de personas y anticipos configurada.",
      "En el diálogo del navegador revise impresora, tamaño A4 horizontal y escala. En iPhone o iPad, guarde o comparta el PDF desde el visor. Más opciones → Descargar Excel y Descargar plantilla conservan los permisos de exportación; Importar reservaciones requiere permiso de operación."
    ],
    "detailsEn": [
      "Choose dates and search first. Print opens a dialog with Everything: reservations and summary, Reservations only or Summary only. Then confirm Print.",
      "More options → Download PDF opens the same choices and downloads an A4 landscape file. PDF and print include every filtered result, including other pages. Documents containing reservations have a separate Phone column; it preserves the country code and shows a dash when no phone is saved. They respect configured guest and deposit visibility.",
      "In the browser dialog check printer, A4 landscape paper and scale. On iPhone or iPad, save or share the PDF from its viewer. More options → Download Excel and Download template keep export permissions; Import reservations requires operational permission."
    ],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Importar reservaciones desde Excel",
    "titleEn": "Import reservations from Excel",
    "text": "Descargue la plantilla desde Reservaciones → Más opciones → Descargar plantilla.",
    "textEn": "Download the template under Reservations → More options → Download template.",
    "details": [
      "Respete los encabezados de la plantilla y complete fechas, horas, clientes y áreas con formatos consistentes. No use un archivo de columnas arbitrarias.",
      "Pulse Importar, elija el archivo y revise el resultado: registros aceptados, duplicados o errores. Corrija solo las filas rechazadas antes de reintentar.",
      "La importación revisa posibles cruces de áreas y horarios. Necesita permiso de operación; Solo lectura no puede importar."
    ],
    "detailsEn": [
      "Keep template headers and use consistent date, time, customer and area formats. Do not upload arbitrary columns.",
      "Click Import, choose the file and review accepted records, duplicates and errors. Correct rejected rows before retrying.",
      "Import checks potential area and time overlaps. It requires operational permission; Read-only cannot import."
    ],
    "adminOnly": false
  },
  {
    "tab": "clients",
    "title": "Crear, editar y buscar clientes",
    "titleEn": "Create, edit and search customers",
    "text": "Abra Clientes → Nuevo para registrar una persona.",
    "textEn": "Open Customers → New to register someone.",
    "details": [
      "Nombre identifica al cliente; Teléfono y Email permiten localizarlo después. Notas conserva información útil para el equipo.",
      "Guarde y use el lápiz para editar. Busque por nombre, teléfono o correo; revise otras páginas antes de crear un duplicado.",
      "En una reserva o cotización, Nombre del cliente también es un buscador. Elegir una sugerencia vincula al cliente existente y completa sus contactos. También puede escribir un cliente nuevo; revise los datos del evento antes de guardar."
    ],
    "detailsEn": [
      "Name identifies the customer; Phone and Email help find them later. Notes keeps useful information for the team.",
      "Save and use the pencil to edit. Search by name, phone or email; check other pages before creating a duplicate.",
      "In a reservation or quote, Customer name also works as a search field. Choosing a suggestion links an existing customer and fills in their contact details. You can also enter a new customer; review event details before saving."
    ],
    "adminOnly": false
  },
  {
    "tab": "clients",
    "title": "Excel de clientes y registros duplicados",
    "titleEn": "Customer Excel export and duplicate records",
    "text": "Clientes incluye importación con plantilla, exportación e impresión.",
    "textEn": "Customers includes import with a template, export and printing.",
    "details": [
      "Descargar Excel incluye todos los clientes que coinciden con el buscador, incluidas otras páginas. Importar clientes permite revisar un Excel o CSV antes de agregar fichas nuevas; Plantilla de clientes descarga un formato vacío con instrucciones.",
      "Antes de crear una ficha busque nombre, teléfono y correo. Para corregir una existente utilice Editar.",
      "Solo Administrador puede enviar clientes a la papelera y restaurarlos desde Seguridad. Revise vínculos antes de eliminar un posible duplicado."
    ],
    "detailsEn": [
      "Download Excel includes all customers matching the search, including other pages. Import customers lets you review Excel or CSV before adding new records; Customer template downloads a blank format with instructions.",
      "Before creating a record search name, phone and email. Use Edit to correct an existing one.",
      "Only Administrator can move customers to trash and restore them from Security. Review links before deleting a possible duplicate."
    ],
    "adminOnly": false
  },
  {
  "tab": "quotes",
  "title": "Buscar cotizaciones y acciones de cada fila",
  "titleEn": "Find quotes and row actions",
  "text": "Cotizaciones muestra número, cliente, fecha de creación, evento, importe y estado.",
  "textEn": "Quotes shows number, customer, creation date, event, amount and status.",
  "details": [
    "Busque por cotización, cliente, área o estado; cambie de página si corresponde.",
    "En Ordenar por elija Fecha del evento, Número de cotización o Fecha de creación. En Orden seleccione ascendente o descendente. Se aplica a todas las páginas y búsquedas; cambiar el orden vuelve a la primera página y limpia la selección de filas. Por defecto se usa la fecha del evento de menor a mayor, luego la hora. La fecha de creación aparece debajo del cliente según la zona horaria del dispositivo y se conserva al editar. Los avisos próximos mantienen su propio orden por evento.",
    "El lápiz edita; Ver abre la vista previa; Convertir en reservación crea el evento confirmado; la papelera elimina según permisos.",
    "Administrador y Gerente pueden eliminar cotizaciones sin reservación vigente vinculada. Seleccionar esta página incluye las convertidas y muestra el aviso si hay un vínculo; no se borra ninguna de las seleccionadas hasta resolverlo y confirmar la eliminación. Operación puede crear, editar y convertir; Solo lectura consulta.",
    "Cotización creada muestra fecha y hora de creación según la zona horaria del dispositivo que abre UnoMesa; no se elige automáticamente por país. AM/PM o 24 horas sigue la preferencia del restaurante. Las fechas y horas del evento conservan el valor guardado."
  ],
  "detailsEn": [
    "Search by quote, customer, area or status; change pages where needed.",
    "In Sort by choose Event date, Quote number or Creation date. In Order choose ascending or descending. This applies across pages and searches; changing the order returns to the first page and clears selected rows. The default is earliest event date first, then time. Creation date appears below the customer in the device's time zone and is preserved when editing. Upcoming reminders keep their own event order.",
    "The pencil edits; View opens the preview; Convert to reservation creates the confirmed event; trash deletes subject to permission.",
    "Administrator and Manager can delete quotes without an existing linked reservation. Select this page includes converted quotes and shows a warning if linked; none of the selected quotes is deleted until the link is resolved and deletion is confirmed. Operations can create, edit and convert; Read-only can view.",
    "Quote created shows its creation date and time in the time zone of the device opening UnoMesa; it is not selected automatically by country. AM/PM or 24-hour display follows the restaurant preference. Event dates and times keep their stored values."
  ],
  "adminOnly": false
},
  {
    "tab": "quotes",
    "title": "Buscar productos dentro de una línea",
    "titleEn": "Search products inside a line",
    "text": "En Cotizaciones → Nuevo, use Producto o servicio como buscador.",
    "textEn": "In Quotes → New, use Product or service as the search box.",
    "details": [
      "Pulse Agregar línea y escriba parte del nombre. Seleccione una sugerencia para traer nombre, descripción y precio del catálogo.",
      "También puede escribir un producto o servicio manual para esa cotización. Revise cantidad y precio unitario después de elegirlo.",
      "Para mantener el catálogo use Configuración → Cotizaciones → Menús y productos. Escribir una línea manual no registra automáticamente un nuevo producto en ese catálogo."
    ],
    "detailsEn": [
      "Click Add line and type part of the name. Choose a suggestion to bring in catalog name, description and price.",
      "You can also enter a manual product or service for that quote. Check quantity and unit price after selection.",
      "Maintain the catalog in Settings → Quotes → Menus and products. A manual quote line does not automatically create a catalog product."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Eliminar filas vacías o llenas de productos",
    "titleEn": "Remove empty or filled product rows",
    "text": "Cada línea de cotización se puede quitar.",
    "textEn": "Every quote line can be removed.",
    "details": [
      "Use el botón de eliminar de la línea para retirar producto, descripción, cantidad y precio juntos, tenga datos o esté vacía.",
      "Esto modifica el formulario; no elimina el producto del catálogo. Los totales se recalculan según las líneas restantes.",
      "Puede quitar todas las líneas mientras prepara el borrador. Para guardar una cotización válida agregue una línea de producto o servicio y complete los campos requeridos."
    ],
    "detailsEn": [
      "Use the line delete button to remove product, description, quantity and price together, whether filled or empty.",
      "This changes the form; it does not delete the catalog product. Totals recalculate from the remaining lines.",
      "You can remove all lines while preparing a draft. To save a valid quote, add a product or service line and complete required fields."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Descripción, cantidad y precio unitario",
    "titleEn": "Description, quantity and unit price",
    "text": "Cada fila calcula cantidad × precio unitario.",
    "textEn": "Each row calculates quantity × unit price.",
    "details": [
      "Producto o servicio es el nombre de la línea. Descripción permite varias líneas para detallar lo incluido.",
      "Cantidad indica unidades o personas a cobrar en esa fila. Precio es por unidad, no el total de toda la fila.",
      "Invitados describe el evento y no sustituye la cantidad de cada producto. Si son 20 menús, revise que la cantidad de esa línea sea 20."
    ],
    "detailsEn": [
      "Product or service is the line name. Description supports multiple lines to explain what is included.",
      "Quantity is the units or people charged on that row. Price is per unit, not the entire row total.",
      "Guests describes the event and does not replace product quantities. For 20 menus, check that the line quantity is 20."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Cómo se calculan subtotal, descuento y propina",
    "titleEn": "How subtotal, discount and tip are calculated",
    "text": "Los totales se recalculan desde las líneas.",
    "textEn": "Totals recalculate from line items.",
    "details": [
      "Subtotal suma cantidad × precio de cada producto. El descuento principal es un porcentaje del subtotal.",
      "La propina se calcula sobre subtotal menos descuento principal. Por ejemplo, subtotal 100, descuento 10% y propina 10% producen 10 de descuento, 9 de propina y total 99 antes de ajustes adicionales.",
      "Los cobros y descuentos adicionales se suman o restan después. Anticipo reduce el saldo, no el precio total del evento."
    ],
    "detailsEn": [
      "Subtotal sums quantity × price for each product. The main discount is a percentage of subtotal.",
      "Tip is calculated on subtotal minus the main discount. For example, subtotal 100, discount 10% and tip 10% give discount 10, tip 9 and total 99 before extra adjustments.",
      "Additional charges and discounts are then added or subtracted. A deposit reduces the balance, not the event total."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Cobros y descuentos adicionales: monto o porcentaje",
    "titleEn": "Additional charges and discounts: amount or percentage",
    "text": "El administrador define conceptos en Configuración → Cotizaciones.",
    "textEn": "Administrators define items in Settings → Quotes.",
    "details": [
      "En Cobros y descuentos adicionales escriba nombre, elija Cobro o Descuento y Monto fijo o Porcentaje. Configure el valor y si se usa.",
      "Al preparar la cotización revise los conceptos aplicados. Un monto fijo utiliza el importe escrito; un porcentaje se calcula sobre el subtotal de productos.",
      "Estos ajustes no cambian la base de la propina principal. No registre el mismo anticipo como descuento y como anticipo recibido si no desea descontarlo dos veces."
    ],
    "detailsEn": [
      "Under Additional charges and discounts enter a name, choose Charge or Discount and Fixed amount or Percentage. Set the value and whether it is used.",
      "Review applied items in the quote. A fixed amount uses the entered amount; a percentage is calculated on the product subtotal.",
      "These adjustments do not change the main tip calculation base. Do not record the same deposit both as a discount and a received deposit unless that double reduction is intended."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Anticipo, saldo y visibilidad en PDF",
    "titleEn": "Deposit, balance and PDF visibility",
    "text": "Anticipo registra un pago recibido del cliente.",
    "textEn": "Deposit records a received customer payment.",
    "details": [
      "Anticipo sugerido calcula cuánto solicitar según el porcentaje y la opción de propina. Solo registre con Agregar anticipo el importe que ya recibió y guarde. Saldo pendiente es total menos anticipo aplicado. El cálculo limita el anticipo aplicado al total para evitar un saldo negativo.",
      "Método de pago registra la forma de ese anticipo; no envía enlaces ni cobra tarjetas por sí mismo.",
      "En Configuración → Cotizaciones hay controles separados para mostrar anticipo en formulario y en vista previa, PDF e impresión. Ocultarlo conserva el importe y el cálculo del saldo.",
      "En una cotización vinculada puede registrar o corregir el anticipo desde Cotizaciones o desde Reservaciones. Guárdelo una sola vez. El importe, el método de pago y el saldo actualizado quedan reflejados en ambos registros."
    ],
    "detailsEn": [
      "Suggested deposit calculates how much to request using the percentage and tip setting. Use Add deposit to record the amount actually received, then save. Outstanding balance is total minus applied deposit. The calculation caps applied deposit at total to avoid a negative balance.",
      "Payment method records how that deposit was received; it does not send payment links or charge cards itself.",
      "Settings → Quotes has separate controls for deposit visibility in the form and in preview, PDF and print. Hiding it preserves the amount and balance calculation.",
      "For a linked quote, enter or correct the deposit in either Quotes or Reservations. Save it once. Both records reflect the amount, payment method and updated balance."
    ],
    "adminOnly": false
  },
  {
    "tab": "quotes",
    "title": "Nota al cliente y observaciones internas",
    "titleEn": "Customer note and internal observations",
    "text": "El formulario separa información para el cliente y para el equipo.",
    "textEn": "The form separates customer-facing and internal information.",
    "details": [
      "Nota para el cliente contiene condiciones que pueden aparecer en el documento, según visibilidad configurada.",
      "Observaciones internas sirven al equipo; no las use como sustituto de condiciones que el cliente debe leer.",
      "El administrador puede definir Mensaje fijo para cliente en Configuración → Cotizaciones. Revise la nota efectiva y la vista previa de cada cotización antes de compartirla."
    ],
    "detailsEn": [
      "Customer note holds terms that may appear in the document, depending on visibility settings.",
      "Internal observations are for the team; they do not replace terms that customers should read.",
      "Administrators can define Fixed customer message in Settings → Quotes. Review the actual note and preview for each quote before sharing."
    ],
    "adminOnly": false
  },
  {
  "tab": "quotes",
  "title": "Contactar, No realizada y avisos ocultos",
  "titleEn": "Contact, Not held and hidden reminders",
  "text": "Las cotizaciones pendientes próximas a su fecha muestran seguimiento.",
  "textEn": "Pending quotes near their event date show follow-up status.",
  "details": [
    "Desde cinco días antes hasta el día del evento aparece Contactar en amarillo. El aviso identifica las cotizaciones por cliente, número y fecha.",
    "Los avisos activos aparecen desplegados. Revisar abre la cotización y Quitar aviso oculta únicamente esa alerta para el restaurante. Ver avisos ocultos permite consultar las próximas y usar Mostrar aviso para recuperarlas; la cotización se conserva.",
    "Después de la fecha, una pendiente se presenta como No realizada en gris. Confirmadas o convertidas no se tratan como pendientes. Cambiar la fecha reactiva un aviso oculto."
  ],
  "detailsEn": [
    "From five days before through event day, Contact appears in yellow. The alert identifies quotes by customer, number and date.",
    "Active reminders are expanded. Review opens the quote and Dismiss reminder hides only that alert for the restaurant. View hidden reminders lists upcoming hidden alerts; use Show reminder to restore one. The quote is preserved.",
    "After the event date, a pending quote displays Not held in gray. Confirmed or converted quotes are not treated as pending. Changing the event date reactivates a dismissed reminder."
  ],
  "adminOnly": false
},
  {
  "tab": "quotes",
  "title": "Convertir una cotización y abrir el vínculo",
  "titleEn": "Convert a quote and open its link",
  "text": "Use Convertir en reservación cuando el cliente confirme.",
  "textEn": "Use Convert to reservation when the customer confirms.",
  "details": [
    "Revise datos, fecha, hora, invitados, área, anticipo y método de pago antes de convertir.",
    "La conversión crea una reservación confirmada con la información del evento y vincula ambos registros. En Reservaciones, Ver cotización abre el documento relacionado.",
    "En la lista, Convertida y Confirmada aparecen como etiquetas separadas y alineadas. Confirmada usa verde suave. Esto solo cambia la presentación, no los datos ni el estado guardado.",
    "Una cotización convertida no se puede borrar mientras tenga una reservación vinculada fuera de la papelera. Al seleccionarla para borrar o pulsar su papelera, Administrador o Gerente ve un aviso con el cliente y la fecha. Ir a reservaciones abre directamente esa reservación y la muestra resaltada, aunque su fecha sea anterior o futura; no necesita buscarla ni cambiar de página. Si el aviso contiene varias, use Ver reservación junto al cliente que desea abrir.",
    "La vista de reservación vinculada muestra únicamente ese registro, sus datos y acciones disponibles. Ver todas las reservaciones vuelve al listado completo. Abrirla no cambia ni elimina información; Editar y Enviar a la papelera conservan sus permisos y confirmaciones. Si ya se eliminó o no tiene acceso, se muestra un aviso en vez de abrir otra reservación.",
    "En el aviso, Desvincular cotización pide confirmación y conserva ambos registros. La reservación mantiene fecha, estado, anticipo y demás datos; la cotización vuelve a Pendiente. Nada se borra automáticamente: si todavía desea eliminar la cotización, vuelva a pulsar la papelera y confirme. Cancelar una reservación no la desvincula.",
    "Al completar la conversión se abre la reservación recién creada en Reservaciones, en su fecha y resaltada. Ver todas las reservaciones vuelve al listado."
  ],
  "detailsEn": [
    "Check details, date, time, guests, area, deposit and payment method before converting.",
    "Conversion creates a confirmed reservation with event information and links both records. In Reservations, View quote opens the related document.",
    "In the list, Converted and Confirmed appear as separate, aligned badges. Confirmed uses soft green. This only changes presentation, not saved data or status.",
    "A converted quote cannot be deleted while it has a linked reservation outside the trash. Selecting it for deletion or pressing its trash button shows an Administrator or Manager a warning with the customer and date. Go to reservations opens that exact reservation and highlights it, even for past or future dates; no search or page change is needed. If the warning contains several, use View reservation beside the customer you want to open.",
    "The linked reservation view shows only that record, its details and available actions. View all reservations returns to the full list. Opening it does not change or delete information; Edit and Move to trash retain their permissions and confirmations. If it was deleted or you no longer have access, a notice appears instead of opening another reservation.",
    "In the warning, Unlink quote asks for confirmation and keeps both records. The reservation keeps its date, status, deposit and other data; the quote returns to Pending. Nothing is deleted automatically: if you still want to delete the quote, press trash again and confirm. Canceling a reservation does not unlink it.",
    "After conversion, Reservations opens the newly created reservation on its date and highlights it. View all reservations returns to the list."
  ],
  "adminOnly": false
},
  {
    "tab": "quotes",
    "title": "PDF, vista previa e impresión en A4",
    "titleEn": "PDF, preview and A4 printing",
    "text": "Abra Ver en una cotización guardada.",
    "textEn": "Open View on a saved quote.",
    "details": [
      "PDF descarga el documento completo, incluidas varias páginas cuando hace falta. Imprimir abre el PDF para conservar su distribución.",
      "En iPhone o iPad el PDF puede abrirse en un visor; use las opciones del dispositivo para guardarlo o imprimirlo.",
      "Si no abre una ventana, use el enlace de documento que ofrece la aplicación. Revise A4 y Ajustar al área imprimible en el visor o impresora; no elija papel de recibos."
    ],
    "detailsEn": [
      "PDF downloads the complete document, including multiple pages when needed. Print opens the PDF to preserve its layout.",
      "On iPhone or iPad the PDF may open in a viewer; use device options to save or print it.",
      "If a window does not open, use the document link provided by the app. Check A4 and Fit to printable area in the viewer or printer; do not choose receipt paper."
    ],
    "adminOnly": false
  },
  {
  "tab": "settings",
  "title": "Estilo, tipografía y colores de cotización",
  "titleEn": "Quote style, font and colors",
  "text": "Abra Configuración → Cotizaciones → Estilo de cotización.",
  "textEn": "Open Settings → Quotes → Quote style.",
  "details": [
    "Elija Moderna, Clásica o Básica. Tipografía ofrece Georgia, Arial, Helvetica y Times New Roman.",
    "Color de la letra cambia el texto; Color del encabezado cambia la cabecera; Color del encabezado de productos cambia la franja de la tabla; Color de acento aplica el detalle de diseño.",
    "Guarde la configuración y abra una vista previa para comprobar el resultado. Estos colores son distintos del tema oscuro de la aplicación y de los colores de Horarios.",
    "Vista previa, arriba en Configuración → Cotizaciones, muestra el diseño con los cambios del borrador y datos de ejemplo. No crea una cotización ni guarda la configuración. Use Guardar cambios arriba o Guardar configuración abajo para aplicarla."
  ],
  "detailsEn": [
    "Choose Modern, Classic or Basic. Font offers Georgia, Arial, Helvetica and Times New Roman.",
    "Text color changes lettering; Header color changes the header; Product header color changes the table band; Accent color applies the design accent.",
    "Save settings and open a preview to check the result. These colors are separate from the application dark theme and Schedule colors.",
    "Preview quote at the top of Settings → Quotes shows the draft design with sample data. It does not create a quote or save settings. Apply changes with Save changes at the top or Save settings at the bottom."
  ],
  "adminOnly": true
},
  {
    "tab": "settings",
    "title": "Numeración inicial de cotizaciones",
    "titleEn": "Starting quote number",
    "text": "El administrador configura Numeración inicial en Configuración → Cotizaciones.",
    "textEn": "Administrators set Starting number in Settings → Quotes.",
    "details": [
      "Use el número desde el que necesita iniciar la secuencia y guarde.",
      "No use este control para editar el número de una cotización ya guardada. La asignación al guardar respeta la secuencia y los números existentes.",
      "Si busca una cotización anterior, use su número en el buscador. Cambiar el número inicial no equivale a borrar o reiniciar registros."
    ],
    "detailsEn": [
      "Enter the number from which the sequence should start and save.",
      "Do not use this control to edit a saved quote number. Saving assigns numbers while respecting the sequence and existing numbers.",
      "To find an older quote, search its number. Changing the starting number does not delete or reset records."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Ocultar y restaurar campos del documento",
    "titleEn": "Hide and restore document fields",
    "text": "Abra Configuración → Cotizaciones → Campos visibles en la cotización.",
    "textEn": "Open Settings → Quotes → Visible quote fields.",
    "details": [
      "Puede quitar nombre, teléfono o correo del cliente, fecha, hora, área, invitados o nota para el cliente de la presentación.",
      "El botón Quitar campo oculta ese campo en vista previa y PDF. En Restaurar use el botón del campo para volver a mostrarlo; luego guarde.",
      "Esto controla presentación, no elimina los datos del registro ni convierte campos obligatorios del formulario en opcionales."
    ],
    "detailsEn": [
      "You can hide customer name, phone or email, event date, time, area, guests or customer note from presentation.",
      "Remove field hides it in preview and PDF. Under Restore click the field button to show it again, then save.",
      "This controls presentation; it does not delete record data or make required form fields optional."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Campos principales personalizados: NIT, empresa y dirección",
    "titleEn": "Custom main fields: tax ID, company and address",
    "text": "Abra Configuración → Cotizaciones → Campos personalizados.",
    "textEn": "Open Settings → Quotes → Custom fields.",
    "details": [
      "Escriba el nombre, por ejemplo NIT o Empresa, y elija Texto corto, Notas, Número o Fecha.",
      "Agregue el campo y use Mostrar para controlar su visibilidad. Al guardar, aparece junto a los campos principales, sin un bloque adicional. Desactivarlo conserva los valores guardados.",
      "Estos campos permiten registrar información; no verifican automáticamente un NIT ni generan una factura fiscal."
    ],
    "detailsEn": [
      "Enter a name, such as Tax ID or Company, and choose Short text, Notes, Number or Date.",
      "Add the field and use Show to control visibility. After saving, it appears alongside the main fields, with no extra section. Disabling it keeps saved values.",
      "These fields store information; they do not automatically validate a tax ID or generate a tax invoice."
    ],
    "adminOnly": true
  },
  {
  "tab": "settings",
  "title": "Catálogo de menús y productos: crear, editar y borrar",
  "titleEn": "Menus and products catalog: create, edit and delete",
  "text": "Abra Configuración → Cotizaciones → Menús y productos.",
  "textEn": "Open Settings → Quotes → Menus and products.",
  "details": [
    "Ingrese nombre, descripción y precio. La descripción admite varias líneas. Guarde el producto para encontrarlo en el buscador de una línea de cotización.",
    "El lápiz permite editar un producto existente. Administrador, Gerente y Operación pueden mantener nombre, descripción y precio.",
    "Solo Administrador puede eliminar productos del catálogo. Quitar una línea de una cotización es una acción diferente y no borra el producto.",
    "Buscar menús guardados filtra por nombre o descripción. Se muestran hasta 5 filas a la vez; desplace la lista para ver las demás. Agregar o Guardar cambios del producto guarda ese producto; los botones de configuración superior e inferior guardan las preferencias de la sección."
  ],
  "detailsEn": [
    "Enter name, description and price. Description accepts multiple lines. Save the product to find it in a quote line search.",
    "The pencil edits an existing product. Administrator, Manager and Operations can maintain name, description and price.",
    "Only Administrator can delete catalog products. Removing a quote line is a different action and does not delete the product.",
    "Search saved menus filters by name or description. Up to 5 rows appear at once; scroll the list for the rest. The product Add or Save changes button saves that product; the top and bottom settings buttons save section preferences."
  ],
  "adminOnly": false
},
  {
    "tab": "settings",
    "title": "Áreas de eventos y áreas de empleados",
    "titleEn": "Event areas and employee areas",
    "text": "Existen dos catálogos de áreas independientes.",
    "textEn": "There are two separate area catalogs.",
    "details": [
      "Configuración → Reservaciones → Áreas para reservaciones organiza espacios de eventos; se usa también en cotizaciones.",
      "Administrador, Gerente y Operación pueden agregar, editar y eliminar áreas de eventos. Seleccione una sugerencia del catálogo en el formulario.",
      "Configuración → Horarios → Áreas organiza empleados y la impresión del horario. Crear un área allí no crea un espacio para reservaciones."
    ],
    "detailsEn": [
      "Settings → Reservations → Reservation areas organizes event spaces; it is also used by quotes.",
      "Administrator, Manager and Operations can add, edit and delete event areas. Select a catalog suggestion in the form.",
      "Settings → Schedules → Areas groups employees and schedule printing. Creating an area there does not create a reservation space."
    ],
    "adminOnly": false
  },
  {
    "tab": "settings",
    "title": "Controles de totales y anticipos de reservaciones",
    "titleEn": "Reservation totals and deposit controls",
    "text": "El administrador configura cuatro controles en Configuración → Reservaciones.",
    "textEn": "Administrators configure four controls in Settings → Reservations.",
    "details": [
      "Mostrar total de personas controla el resumen de invitados. Mostrar total de anticipos en el encabezado controla el importe resumido.",
      "Mostrar anticipo y método de pago en la lista controla esas columnas. Mostrar anticipos en el formulario controla la entrada de esos datos.",
      "Guarde la sección y compruebe Reservaciones. La visibilidad de anticipos de Cotizaciones se configura aparte."
    ],
    "detailsEn": [
      "Show total people controls the guest summary. Show total deposits in the header controls the summarized amount.",
      "Show deposit and payment method in the list controls those columns. Show deposits in the form controls data entry visibility.",
      "Save the section and check Reservations. Quote deposit visibility is configured separately."
    ],
    "adminOnly": true
  },
  {
    "tab": "schedules",
    "title": "Empleados: nombre, ID, teléfono y área",
    "titleEn": "Employees: name, ID, phone and area",
    "text": "Configure el catálogo en Configuración → Horarios → Empleados.",
    "textEn": "Set up the catalog in Settings → Schedules → Employees.",
    "details": [
      "Complete nombre, ID opcional, teléfono y área. Guarde para incluir al empleado en la selección de Horarios.",
      "La lista de Configuración muestra hasta 10 empleados a la vez; en pantallas pequeñas puede mostrar menos. Desplace dentro de ella con la rueda del mouse, el trackpad, la barra lateral o el dedo para ver los demás. También puede enfocarla con Tab y desplazarse con el teclado; no hay un límite de 10 empleados guardados.",
      "Buscar empleados filtra por nombre, ID, teléfono o área mientras escribe, sin distinguir mayúsculas ni tildes. El contador indica coincidencias y total; Limpiar vuelve a mostrar la lista. Al cambiar la búsqueda, la lista vuelve al inicio. Buscar no modifica empleados ni descarta un formulario de edición abierto.",
      "El lápiz carga sus datos para editar; Guardar cambios confirma y Cancelar abandona la edición. El botón de papelera elimina según la confirmación mostrada.",
      "Empleado es una persona programada en el horario; Usuario es una cuenta con acceso a UnoMesa. Crear un empleado no envía una invitación de acceso."
    ],
    "detailsEn": [
      "Enter name, optional ID, phone and area. Save to include the employee in Schedule selection.",
      "The Settings list shows up to 10 employees at a time; smaller screens may show fewer. Scroll inside it with the mouse wheel, trackpad, scrollbar or finger to see the rest. You can also focus it with Tab and scroll with the keyboard; this is not a limit of 10 saved employees.",
      "Search employees filters by name, ID, phone or area as you type, ignoring case and accents. The counter shows matches and total; Clear restores the list. Changing the search returns the list to the top. Searching does not modify employees or discard an open edit form.",
      "The pencil loads details for editing; Save changes confirms and Cancel abandons editing. The trash button deletes according to the displayed confirmation.",
      "An employee is a person being scheduled; a user is an account with UnoMesa access. Creating an employee does not send a login invitation."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Definir turnos y áreas del personal",
    "titleEn": "Define shifts and staff areas",
    "text": "Configuración → Horarios contiene Áreas y Turnos. Cada Entrada y Salida permite elegir Hora o Texto.",
    "textEn": "Settings → Schedules contains Areas and Shifts. Each Start and End field lets you choose Time or Text.",
    "details": [
      "Cree áreas para agrupar al personal. En Turnos escriba un Nombre del turno, por ejemplo Mañana. Junto a Entrada y a Salida elija Hora o Texto de forma independiente. Hora muestra hora, minutos y AM/PM según el formato; Texto permite hasta 40 caracteres, incluyendo letras y números.",
      "Ejemplo: Entrada en Hora con 09:00 AM y Salida en Texto con CIERRE. Para mostrar exactamente 9:00 M - CIERRE, elija Texto en ambos campos y escriba 9:00 M en Entrada y CIERRE en Salida. Puede usar dos horas, dos textos o una combinación. No hace falta un selector adicional para mostrarlo.",
      "Pulse Agregar turno para guardarlo. El calendario muestra Entrada - Salida; el selector, PDF e impresión incluyen también el nombre. Excel conserva entrada y salida en sus columnas. El texto escrito no se traduce ni se convierte a otro formato de hora automáticamente.",
      "El botón Editar carga el turno para editar y lleva al formulario. Cambiar entre Hora y Texto conserva ambos borradores mientras edita, pero se guarda únicamente la opción activa de cada campo. Guarde los cambios o use Cancelar; editar un turno actualiza sus horarios vinculados. Los nombres y horas de turnos anteriores se conservan.",
      "Con Texto puede activar Agregar hora para cálculo en cada extremo y seleccionar una hora numérica (AM/PM o 24 horas). Por ejemplo, Entrada 09:00 y Salida CIERRE con hora de cálculo 17:00 suman 8 horas antes del descanso configurado. Se mantiene CIERRE en calendario, PDF, impresión y Excel de horarios; la hora auxiliar solo sirve para el cálculo. Complete ambos extremos para contabilizar: si falta alguno, Reportes → Empleados, días y horas programadas (Advanced) lo cuenta en Días sin cálculo. Un fin anterior al inicio se considera del día siguiente; esto calcula horas programadas, no asistencia real.",
      "Los catálogos de personal se administran desde Configuración. Si su rol no permite cambiarlos, solicite al administrador el alta o modificación. Después abra Horarios y seleccione empleados y fechas para asignar el turno."
    ],
    "detailsEn": [
      "Create areas to group staff. In Shifts enter a Shift name, such as Morning. Beside Start and End choose Time or Text independently. Time shows hours, minutes and AM/PM according to the format; Text accepts up to 40 characters, including letters and numbers.",
      "Example: Start in Time mode with 09:00 AM and End in Text mode with CLOSING. To display exactly 9:00 M - CIERRE, choose Text in both fields and enter 9:00 M in Start and CIERRE in End. Use two times, two texts or a combination. No additional display selector is needed.",
      "Select Add shift to save it. The calendar shows Start - End; the selector, PDF and printing also include the name. Excel keeps start and end in their columns. Entered text is not translated or converted to a different time format automatically.",
      "The Edit button loads the shift for editing and moves to its form. Switching between Time and Text preserves both drafts while editing, but only the active option for each field is saved. Save changes or use Cancel; editing a shift updates its linked schedules. Previous shift names and times are preserved.",
      "With Text, optionally enable Add time for calculation for each endpoint and select a numeric time (AM/PM or 24-hour). For example, Start 09:00 and End CLOSING with calculation time 17:00 count as 8 hours before the configured break. CLOSING remains visible in the calendar, PDF, print and schedule Excel; the auxiliary time is only for calculation. Both endpoints need numeric times; otherwise Reports → Employees, scheduled days and hours (Advanced) counts the shift under Days without calculation. An end before the start is treated as the following day. These are scheduled hours, not actual attendance.",
      "Staff catalogs are managed in Settings. If your role cannot change them, ask the administrator to add or edit them. Then open Schedules and choose employees and dates to assign the shift."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Panel lateral y selección múltiple de empleados",
    "titleEn": "Side panel and multiple employee selection",
    "text": "Horarios coloca el panel junto al calendario en pantallas grandes.",
    "textEn": "Schedules places the panel beside the calendar on wide screens.",
    "details": [
      "En iOS y Android deslice a la izquierda sobre el nombre del empleado para asignarle un turno. También puede deslizar sobre la cabecera de Horarios o pulsar Asignar turnos para abrir la selección desde la derecha. Toque una casilla para abrir ese empleado y fecha. Deslice a la derecha sobre el título del panel, pulse X o toque fuera para cerrarlo; el borrador se conserva hasta guardar o salir del módulo. Sobre las fechas, deslizar sigue moviendo los días. Al abrir, el calendario se centra en hoy; pulse Hoy para regresar después de explorar. En web use Abrir y Minimizar.",
      "Busque por nombre, área o ID y marque las casillas. Todos visibles agrega los empleados que coinciden con la búsqueda a la selección; Limpiar quita la selección.",
      "El contador indica cuántos empleados están seleccionados. Cambiar la búsqueda no elimina selecciones anteriores; revise el contador antes de guardar o borrar."
    ],
    "detailsEn": [
      "On iOS and Android swipe left on an employee name to assign that employee. You can also swipe left on the Schedules header or tap Assign shifts to open selection from the right. Tap a cell to open that employee and date. Swipe right on the panel header, tap X or tap outside to close it; the draft remains until you save or leave the module. Swiping over dates still scrolls the days. On entry the calendar centers on today; tap Today to return after browsing. On the web use Open and Minimize.",
      "Search by name, area or ID and check boxes. All visible adds employees matching the search to the selection; Clear removes the selection.",
      "The counter shows selected employees. Changing the search does not remove prior selections; check the counter before saving or deleting."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Asignar una fecha o rango, comida y notas",
    "titleEn": "Assign one date or a range, meals and notes",
    "text": "Seleccione primero los empleados en Horarios.",
    "textEn": "Select employees in Schedules first.",
    "details": [
      "Una fecha asigna un día; Rango muestra Desde y Hasta. La fecha final no puede ser anterior a la inicial.",
      "Elija Turno, Descanso, Permiso o Vacaciones. Vacaciones admite una fecha o rango y no suma horas de trabajo programadas. Para Turno seleccione el horario y, si aplica, Inicio comida y Fin comida. Ambos campos de comida aparecen uno debajo del otro, con hora y minutos completos y AM/PM cuando corresponda. La X borra únicamente la hora de ese campo. Notas o motivo agrega información de la asignación.",
      "Guardar o modificar aplica a todas las personas y fechas seleccionadas. Puede reemplazar asignaciones existentes; revise el alcance antes de confirmar."
    ],
    "detailsEn": [
      "One date assigns a day; Range shows From and To. The end date cannot precede the start.",
      "Choose Shift, Day off, Leave or Vacation. Vacation accepts one date or a range and does not add scheduled work hours. For Work select the shift and, when applicable, Meal start and Meal end. The two meal fields are stacked vertically, showing full hours and minutes, plus AM/PM when selected. The X clears only that field's time. Notes or reason adds assignment information.",
      "Save or modify applies to all selected people and dates. It may replace existing assignments; review the scope before confirming."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Colores de Turno, Descanso, Permiso y Vacaciones",
    "titleEn": "Colors for Shift, Day off, Leave and Vacation",
    "text": "Use Color de casilla en el panel de Horarios.",
    "textEn": "Use Cell color in the Schedule panel.",
    "details": [
      "Auto usa verde para trabajo, gris para descanso, tono durazno para permiso y lavanda para vacaciones. Puede elegir otro tono claro de la paleta.",
      "El color elegido se aplica a las personas y fechas seleccionadas cuando guarda; no cambia todas las asignaciones de ese tipo automáticamente.",
      "En PDF e impresión el fondo cubre toda la casilla con texto oscuro. Para imprimir colores, seleccione una impresora y un modo de impresión a color."
    ],
    "detailsEn": [
      "Auto uses green for work, gray for day off, peach for leave and lavender for vacation. You can choose another light palette shade.",
      "The chosen color applies to selected people and dates when saved; it does not automatically recolor every assignment of that type.",
      "PDF and print fill the entire cell with a light background and dark text. To print in color, select a color printer and color printing mode."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Copiar, borrar y deshacer horarios",
    "titleEn": "Copy, delete and undo schedules",
    "text": "Horarios ofrece varias formas de reutilizar asignaciones.",
    "textEn": "Schedules offers several ways to reuse assignments.",
    "details": [
      "Para copiar y pegar en el calendario, pulse Seleccionar casillas, marque el origen y pulse Copiar. Marque el destino, pulse Pegar, revise qué valores se reemplazarán y pulse Confirmar pegado. Puede repetir una casilla en varios destinos. Deshacer revierte el último pegado completo.",
      "Copiar por fechas usa los empleados activos seleccionados y llena casillas vacías. Marque Reemplazar horarios existentes para incluir destinos ocupados. Las vacaciones se conservan en esta copia por fechas. Copiar mes anterior también pide confirmación y muestra los meses afectados.",
      "Borrar fecha o Borrar rango afecta la selección y pide confirmación. Borrar este día corresponde a la asignación cargada. Borrar un horario no elimina al empleado.",
      "Deshacer aparece junto al calendario e indica el tipo de acción, número de casillas y fechas. Revierte tu último cambio guardado de asignaciones en esta sucursal: asignar, modificar, mover, copiar o borrar. Una acción de varias casillas se deshace completa. Si otro cambio afectó una de ellas, no se revierte ninguna.",
      "La última acción propia sigue disponible al volver a abrir Horarios. Solo se puede deshacer un nivel; no incluye cambios anteriores a instalar esta función, catálogos de empleados o turnos, instrucciones de área ni texto aún sin guardar. Deshacer una asignación nueva vuelve a dejar esa casilla vacía y conserva el historial privado del cambio."
    ],
    "detailsEn": [
      "To copy and paste in the calendar, choose Select cells, mark the source and select Copy. Mark the destination, select Paste, review the replacements and select Confirm paste. You can repeat one cell across several destinations. Undo reverses the entire last paste.",
      "Copy by date uses the selected active employees and fills empty cells. Select Replace existing schedules to include occupied destinations. Vacation entries are preserved in a date-range copy. Copy previous month also asks for confirmation and shows the affected months.",
      "Delete date or Delete range affects the selection and asks for confirmation. Delete this day refers to the loaded assignment. Deleting a schedule does not delete an employee.",
      "Undo appears beside the calendar with the action type, cell count and dates. It reverses your last saved assignment change in this location: assign, edit, move, copy or delete. Multiple cells are undone as one complete action. If another change affected any of them, none are reverted.",
      "Your last action remains available when reopening Schedules. Undo has one level; it excludes changes made before this feature was installed, employee or shift catalogs, area instructions and unsaved text. Undoing a new assignment leaves that cell empty again while retaining the change in private history."
    ],
    "adminOnly": false
  },
  {
    "tab": "schedules",
    "title": "Imprimir horarios por rango y áreas",
    "titleEn": "Print schedules by range and areas",
    "text": "Pulse Imprimir o Descargar PDF encima del calendario y confirme después de elegir sus opciones.",
    "textEn": "Select Print or Download PDF above the calendar, choose your options, and confirm.",
    "details": [
      "Seleccione fechas inicial y final; pueden ser distintas al mes visible del calendario.",
      "En Áreas para PDF e impresión marque una o varias áreas; Todas y Ninguna facilitan la selección. Ese filtro se aplica tanto a Descargar PDF como a Imprimir.",
      "Descargar PDF y Imprimir usan el mismo documento A4 horizontal, con fechas en bloques de hasta 14 días, encabezados repetidos y colores de casilla. Excel descarga el rango según su permiso; el filtro de áreas de PDF e impresión no cambia Excel.",
      "La asignación de turnos y la impresión o el PDF del horario muestran empleados activos. Un empleado marcado inactivo deja de aparecer en esos horarios aunque tenga turnos antiguos guardados. Sus registros históricos siguen disponibles en los reportes correspondientes."
    ],
    "detailsEn": [
      "Choose start and end dates; they can differ from the visible calendar month.",
      "Under Areas for PDF and print check one or more areas; All and None simplify selection. This filter applies to both Download PDF and Print.",
      "Download PDF and Print use the same landscape A4 document, with dates in blocks of up to 14 days, repeated headers and cell colors. Excel downloads the range subject to permission; the PDF/print area filter does not change Excel.",
      "Shift assignment, printed schedules and schedule PDFs show active employees. An inactive employee is omitted even if older shifts remain on file. Past records remain available in the relevant reports."
    ],
    "adminOnly": false
  },
  {
  "tab": "reports",
  "title": "Tipos de reportes: clientes, cotizaciones y anticipos",
  "titleEn": "Report types: customers, quotes and deposits",
  "text": "Reportes requiere Advanced y rol Administrador.",
  "textEn": "Reports requires Advanced and Administrator role.",
  "details": [
    "Todas las cotizaciones incluye todos los estados; Cotizaciones pendientes solo el estado Pendiente, incluso si el evento ya pasó; Valor de cotizaciones aprobadas incluye aprobadas y convertidas. El resumen muestra los totales del período. Los importes de cotización no equivalen a cobros.",
    "Anticipos por método consolida los importes registrados y permite abrir el detalle de origen. Usa el anticipo de la reserva vinculada y evita duplicar el de su cotización. Incluye canceladas; no es un historial de pagos o reembolsos.",
    "Elija tipo y fechas para consultar el resumen completo. La búsqueda y la paginación solo cambian las filas del desglose; no cambian los indicadores ni la gráfica. Imprimir y Excel incluyen el resumen y todas las filas filtradas del desglose elegido, dentro de sus límites. Excel conserva números y separa Resumen, Desglose y Criterios.",
    "Clientes con más reservaciones excluye canceladas y agrupa por cliente vinculado; sin vínculo, por nombre y teléfono. Detalle de reservaciones incluye canceladas y muestra su estado. Ambos usan la fecha del evento y excluyen la papelera."
  ],
  "detailsEn": [
    "All quotes includes every status; Pending quotes includes only Pending status, even after the event; Approved quote value includes approved and converted quotes. The summary shows totals for the period. Quote amounts are not collected payments.",
    "Deposits by method consolidates recorded amounts and lets you open source details. It uses the linked reservation deposit without duplicating its quote deposit. Includes cancellations; it is not a payment or refund ledger.",
    "Choose a report and dates to see the full summary. Search and pagination only change breakdown rows; they do not change metrics or the chart. Print and Excel include the summary and all filtered rows in the selected breakdown, within their limits. Excel preserves numbers and separates Summary, Breakdown and Criteria.",
    "Customers with the most reservations excludes cancellations and groups by linked customer; otherwise by name and phone. Reservation details includes cancellations and their status. Both use event dates and exclude trash."
  ],
  "adminOnly": true
},
  {
    "tab": "reports",
    "title": "Reportes operativos: conversión, cancelación y demanda",
    "titleEn": "Operational reports: conversion, cancellation and demand",
    "text": "Abra Reportes y seleccione el análisis operativo.",
    "textEn": "Open Reports and select an operational analysis.",
    "details": [
      "Conversión de cotizaciones muestra el total, las convertidas y la tasa global: convertidas divididas entre todas las cotizaciones del período. Una convertida tiene una reserva vinculada no cancelada. Elija Por mes, Por área o Detalle de origen; las tasas de cada grupo se recalculan con sus propios totales, no se promedian.",
      "Cancelaciones de reservaciones resume todas las reservas, las canceladas, las no canceladas y la tasa global. Puede explorar los resultados por mes, por área o en el detalle de origen.",
      "Demanda por día y hora excluye canceladas y resume reservas e invitados. El desglose inicial reúne los siete días de la semana; también puede consultar hora de inicio, área y detalle. Los promedios incluyen todos los días calendario del rango, incluso sin reservas o si el restaurante no abre. Los invitados son personas reservadas, no asistencia real.",
      "Los indicadores y la gráfica conservan el período completo al buscar o cambiar de página. Las fechas corresponden al evento; estos reportes no son predicciones de ventas ni contabilidad fiscal. Revise el rango y los criterios antes de interpretar un resultado vacío."
    ],
    "detailsEn": [
      "Quote conversion shows the total, converted quotes and overall rate: converted divided by all quotes in the period. A converted quote has a linked non-cancelled reservation. Choose By month, By area or Source detail; each group rate is recalculated using its own totals, never averaged.",
      "Reservation cancellations summarizes all reservations, cancelled and non-cancelled reservations, and the overall cancellation rate. Explore results by month, by area or in source details.",
      "Demand by day and hour excludes cancellations and summarizes bookings and guests. The initial breakdown covers all seven weekdays; starting hour, area and source details are also available. Averages include every calendar day in the range, even without bookings or when the restaurant is closed. Guests are booked people, not actual attendance.",
      "Metrics and the chart retain the full period when searching or changing pages. Dates refer to the event; these reports are not sales forecasts or tax accounting. Check the range and calculation basis before interpreting an empty result."
    ],
    "adminOnly": true
  },
  {
  "tab": "reports",
  "title": "Saldos, anticipación y comparación de períodos",
  "titleEn": "Balances, lead time and period comparisons",
  "text": "Reportes incluye análisis de seguimiento.",
  "textEn": "Reports includes follow-up analysis.",
  "details": [
    "Saldos de eventos próximos muestra saldos positivos de cotizaciones vinculadas a reservas no canceladas, desde hoy y dentro de las fechas elegidas. El saldo usa el total de la cotización y el anticipo registrado desde cualquiera de los dos documentos vinculados.",
    "Anticipación consolida las reservas por rangos y muestra el total, los registros con anticipación interpretable, el rango más frecuente y el porcentaje registrado con hasta siete días. Los porcentajes usan todas las reservas del período. Los registros sin fecha interpretable se conservan; no se calcula una media ni mediana a partir de rangos.",
    "Anticipación compara la fecha del evento con la fecha de ingreso a UnoMesa en la zona del dispositivo. Excluye canceladas; una importación puede tener una fecha de ingreso distinta de la reserva original. Consulte los criterios y observaciones para interpretar registros posteriores al evento o sin fecha.",
    "Comparación usa el período inmediatamente anterior de igual duración. Reservaciones incluye canceladas; Invitados las excluye. La diferencia de conversión se expresa en puntos porcentuales; un guion significa que no hay base para calcular."
  ],
  "detailsEn": [
    "Upcoming event balances shows positive quote balances linked to non-cancelled reservations, from today within the selected dates. The balance uses the quote total and the deposit recorded from either linked document.",
    "Lead time consolidates reservations into bands and shows the total, entries with interpretable lead time, the most common band and the share recorded within seven days. Percentages use all reservations in the period. Entries without an interpretable date are retained; no mean or median is calculated from bands.",
    "Lead time compares the event date with the date entered into UnoMesa in the device time zone. It excludes cancellations; an import may have an entry date different from the original booking. Check calculation criteria and notes when interpreting entries after the event or without dates.",
    "Comparison uses the immediately preceding period of equal length. Reservations includes cancellations; Guests excludes them. Conversion differences are percentage points; a dash means there is no basis for calculation."
  ],
  "adminOnly": true
},
  {
    "tab": "reports",
    "title": "Reporte de horas programadas y comidas",
    "titleEn": "Scheduled hours and meal report",
    "text": "Elija Empleados, días y horas programadas en Reportes.",
    "textEn": "Choose Employees, days and scheduled hours in Reports.",
    "details": [
      "Seleccione el período y busque el empleado. Consulte nombre, código, área, días y horas programadas, comidas, descansos, permisos y vacaciones.",
      "Las horas netas usan entrada y salida numéricas o las horas auxiliares configuradas para texto, y admiten turnos nocturnos. La comida de la casilla sustituye los minutos de comida del turno. Días sin cálculo cuenta horarios incompletos o comidas incompatibles; sus duraciones no se suman. Descansos, permisos y vacaciones se cuentan por su tipo, no por las notas, y no suman horas. Se incluyen empleados inactivos y todas sus áreas del período.",
      "Es un reporte de programación: no registra automáticamente marcajes de entrada, salarios ni nómina. Para corregirlo revise Horarios y los turnos de origen."
    ],
    "detailsEn": [
      "Select the period and search for an employee. Review name, code, area, scheduled days and hours, meals, days off, leave and vacation.",
      "Net hours use numeric times or configured calculation times for text labels, including overnight shifts. A meal on the assignment replaces the shift meal minutes. Days without calculation counts incomplete times or incompatible meals; their durations are excluded. Days off, leave and vacation are counted by type rather than notes and add no hours. Inactive employees and all their areas in the period are included.",
      "This is a scheduling report: it does not automatically record clock-ins, wages or payroll. Correct source Schedules and shifts when needed."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Invitar usuarios y elegir idioma del correo",
    "titleEn": "Invite users and choose email language",
    "text": "Abra Configuración → Usuarios y accesos como Administrador.",
    "textEn": "Open Settings → Users and access as Administrator.",
    "details": [
      "Ingrese nombre, correo e Idioma del correo. Revise Sucursales permitidas y el rol de cada local seleccionado; envíe la invitación. Compruebe el correo antes de enviar.",
      "El invitado abre el enlace, revisa empresa, sucursales y roles, y crea su contraseña. Invitado es distinto de Activo. Un miembro activo de la misma empresa conserva su cuenta al recibir nuevos accesos.",
      "Reenviar genera un nuevo enlace e invalida el anterior. Cancelar retira una invitación. Respete el límite de usuarios del plan."
    ],
    "detailsEn": [
      "Enter name, email and Email language. Review Allowed locations and the role for each selected location, then send. Check the email carefully.",
      "The invitee opens the link, reviews the company, locations and roles, and sets a password. Invited differs from Active. Existing active company members keep their account when receiving more locations.",
      "Resend creates a new link and invalidates the previous one. Cancel withdraws an invitation. Respect the plan user limit."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Editar roles, desactivar y eliminar acceso",
    "titleEn": "Edit roles, deactivate and delete access",
    "text": "En Usuarios, busque la persona y use Editar.",
    "textEn": "In Users, search for the person and click Edit.",
    "details": [
      "Puede cambiar nombre y rol según permisos. El administrador principal no cambia de rol desde ese editor: use Cuenta → Transferir administración.",
      "Desactivar y Eliminar acceso afectan solo a la sucursal actual. En Editar → Sucursales permitidas, el propietario principal puede retirar o agregar otros locales. Las demás membresías y los registros se conservan.",
      "Los invitados comparten el plan del restaurante pero conservan sus roles. Advanced no convierte automáticamente a todos en administradores."
    ],
    "detailsEn": [
      "Change name and role as permitted. The main administrator cannot change role from this editor: use Account → Transfer administration.",
      "Deactivate and Delete access affect only the current location. In Edit → Allowed locations, the principal owner can remove or add other locations. Other memberships and records are preserved.",
      "Invitees share the restaurant plan but retain their roles. Advanced does not automatically make everyone an administrator."
    ],
    "adminOnly": true
  },
  {
    "tab": null,
    "title": "Qué permite cada rol",
    "titleEn": "What each role allows",
    "text": "El rol determina acciones dentro del plan contratado.",
    "textEn": "Role determines actions within the subscribed plan.",
    "details": [
      "Administrador gestiona usuarios y configuración; Reportes además requiere Advanced. Solo el propietario administra pagos y transferencia.",
      "Gerente crea y modifica clientes, reservaciones y cotizaciones, elimina reservaciones y cotizaciones no convertidas y gestiona horarios cuando el plan los incluye.",
      "Operación crea y modifica clientes, reservaciones, cotizaciones, productos y áreas de eventos; no elimina cotizaciones o reservaciones ni modifica horarios. Solo lectura consulta e imprime; Excel depende del permiso del administrador."
    ],
    "detailsEn": [
      "Administrator manages users and settings; Reports also requires Advanced. Only the owner manages billing and ownership transfer.",
      "Manager creates and edits customers, reservations and quotes, deletes reservations and unconverted quotes, and manages schedules when the plan includes them.",
      "Operations creates and edits customers, reservations, quotes, products and event areas; it cannot delete quotes/reservations or edit schedules. Read-only views and prints; Excel depends on administrator permission."
    ],
    "adminOnly": false
  },
  {
    "tab": "settings",
    "title": "Permitir o bloquear descargas Excel",
    "titleEn": "Allow or block Excel downloads",
    "text": "El administrador controla la exportación del equipo en Configuración → Usuarios y accesos.",
    "textEn": "The administrator controls team exports in Settings → Users and access.",
    "details": [
      "El permiso afecta descargas de Gerente, Operación y Solo lectura. El Administrador conserva su capacidad de exportación.",
      "Si Excel o Plantilla aparece desactivado con un aviso de permiso, consulte al administrador. Tener acceso a ver datos no garantiza poder descargarlos.",
      "Imprimir e Importar conservan sus permisos propios; permitir Excel no concede capacidad para crear, editar ni borrar."
    ],
    "detailsEn": [
      "The permission affects Manager, Operations and Read-only downloads. Administrator retains export access.",
      "If Excel or Template is disabled with a permission notice, ask the administrator. Viewing data does not guarantee download permission.",
      "Print and Import retain their own permissions; allowing Excel does not grant create, edit or delete access."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Cambiar correo de acceso y transferir administración",
    "titleEn": "Change login email and transfer administration",
    "text": "Abra Configuración → Cuenta.",
    "textEn": "Open Settings → Account.",
    "details": [
      "Para cambiar el correo de acceso escríbalo dos veces, solicite los códigos al correo actual y al nuevo e introduzca ambos dentro de la misma sesión en Configuración → Cuenta. Puede cancelar mientras esté pendiente. Esto es distinto del correo comercial mostrado en cotizaciones.",
      "Transferir administración permite elegir otro usuario activo como administrador principal. La cuenta que transfiere pasa a Gerente.",
      "Eliminar mi cuenta exige que exista otro administrador activo y escribir el texto de confirmación. Elimina el acceso personal, no los datos del restaurante.",
      "La transferencia se guarda completa en una sola operación. Si falla, se conserva el propietario y los roles anteriores. No se puede eliminar una cuenta que todavía sea propietaria de un restaurante; primero transfiera su administración."
    ],
    "detailsEn": [
      "To change your login email, enter it twice, request codes to the current and new addresses and enter both within the same session in Settings → Account. You can cancel a pending change. This differs from the business email displayed on quotes.",
      "Transfer administration lets you choose another active user as main administrator. The transferring account becomes Manager.",
      "Delete my account requires another active administrator and the confirmation text. It deletes personal access, not restaurant data.",
      "Ownership transfer is saved in one complete operation. If it fails, the previous owner and roles remain. An account that still owns a restaurant cannot be deleted; transfer ownership first."
    ],
    "adminOnly": true
  },
  {
  "tab": "settings",
  "title": "Códigos por email: activar, reenviar y desactivar",
  "titleEn": "Email codes: enable, resend and disable",
  "text": "Verificación en dos pasos es opcional y personal.",
  "textEn": "Two-step verification is optional and personal.",
  "details": [
    "Ingrese con contraseña o con Google en una cuenta normal. En Configuración → Verificación en dos pasos pulse Activar con código por email e ingrese los seis dígitos enviados a su correo. Si ya está activada, entrar con Google no omite el código de UnoMesa. La cuenta especial de soporte conserva contraseña más código.",
    "Cada código vence en diez minutos y se utiliza una vez. Espere 60 segundos para reenviar; hay cinco intentos por código y límites adicionales de envío.",
    "Desactivar también pide un código. Si no llega, revise spam y la dirección de su cuenta; si indica que el envío no está configurado, contacte al responsable de UnoMesa. No se usa QR."
  ],
  "detailsEn": [
    "Sign in with a password or Google on an ordinary account. In Settings → Two-step verification, select Enable with email code and enter the six digits sent to your email. If enabled, Google sign-in does not bypass the UnoMesa code. The special support account still requires password plus code.",
    "Each code expires in ten minutes and is single-use. Wait 60 seconds to resend; there are five attempts per code and additional sending limits.",
    "Disabling also requires a code. If it does not arrive, check spam and your account address; if sending is not configured, contact UnoMesa support. No QR is used."
  ],
  "adminOnly": false
},
  {
    "tab": "settings",
    "title": "Papelera de reservaciones: consultar quién eliminó, motivo y dispositivo, o restaurar",
    "titleEn": "Reservation trash: check who deleted a booking, the reason and device, or restore it",
    "text": "El administrador accede desde Configuración → Seguridad.",
    "textEn": "Administrators access this in Settings → Security.",
    "details": [
      "Busque por cliente, número, fecha o tipo. La búsqueda abarca la papelera del restaurante. En una reserva puede consultar quién la eliminó, el motivo y el dispositivo cuando se registró. Si aparece Sin registrar, ese registro no permite identificar el dispositivo.",
      "Restaurar recupera un registro mientras esté dentro del plazo disponible de 365 días. Revise sus relaciones y posibles coincidencias.",
      "Eliminar definitivamente pide confirmación y no equivale a Restaurar. No lo use para ocultar temporalmente un registro ni prometa recuperación después de esa acción."
    ],
    "detailsEn": [
      "Search by customer, number, date or type across the restaurant’s trash. A reservation can show who deleted it, the reason and the device when recorded. If it says Not recorded, the device cannot be identified from that entry.",
      "Restore recovers a record within the available 365-day window. Review its relationships and possible matches.",
      "Permanent deletion asks for confirmation and is not Restore. Do not use it for temporary hiding or promise recovery afterward."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Respaldo Excel, JSON e historial reciente",
    "titleEn": "Excel backup, JSON and recent history",
    "text": "Configuración → Seguridad ofrece respaldos e historial.",
    "textEn": "Settings → Security offers backups and history.",
    "details": [
      "Descargar respaldo Excel genera una copia de datos; Respaldo técnico JSON ofrece una salida técnica. Guarde estos archivos en un lugar privado.",
      "Descargar no programa respaldos automáticos ni vuelve a importar todo el archivo. La interfaz no ofrece una restauración completa de JSON con un clic.",
      "Historial reciente permite revisar acciones registradas, como modificaciones, exportaciones e impresiones, con usuario, rol, fecha y sección.",
      "El respaldo del navegador tiene un límite conjunto de 10,000 registros y 20 MB. Si se supera, la operación se detiene antes de descargar; solicite a soporte un respaldo mayor. No es un respaldo transaccional de Supabase, ni incluye contraseñas o archivos del almacenamiento. Evite editar datos mientras se prepara.",
      "Para revisar una reservación eliminada, abra Configuración → Seguridad → Historial de cambios y consulte el detalle de la eliminación. Revise el motivo, la persona y el dispositivo registrados. Un dispositivo compartido no identifica por sí solo a quien lo utilizó."
    ],
    "detailsEn": [
      "Download Excel backup creates a data copy; Technical JSON backup provides technical output. Keep these files private.",
      "Downloading does not schedule automatic backups or reimport the whole file. The interface does not provide one-click full JSON restoration.",
      "Recent history helps review recorded actions such as changes, exports and printing, with user, role, date and section.",
      "The browser backup has a combined limit of 10,000 records and 20 MB. Exceeding it stops the operation before downloading; request a larger backup from support. This is not a transactional Supabase backup and does not include passwords or storage files. Avoid editing records while it is being prepared.",
      "To investigate a deleted reservation, open Settings → Security → Change history and check the deletion details. Review the recorded reason, person and device. A shared device alone does not identify who used it."
    ],
    "adminOnly": true
  },
  {
    "tab": "settings",
    "title": "Planes Basic, Intermediate y Advanced",
    "titleEn": "Basic, Intermediate and Advanced plans",
    "text": "Los planes se comparten por restaurante, no por cada invitado.",
    "textEn": "Plans are shared per restaurant, not purchased separately by each invitee.",
    "details": [
      "Basic incluye clientes, reservaciones y cotizaciones, con un usuario. Intermediate agrega horarios y permite cinco usuarios.",
      "Advanced permite quince usuarios e incluye reportes; solo Administrador puede abrir Reportes. Subir de plan no cambia automáticamente los roles.",
      "Todos incluyen el asistente con 50 solicitudes compartidas al mes. Crear empleados del horario y crear usuarios de acceso son acciones distintas."
    ],
    "detailsEn": [
      "Basic includes customers, reservations and quotes with one user. Intermediate adds schedules and allows five users.",
      "Advanced allows fifteen users and includes reports; only Administrator can open Reports. Upgrading does not automatically change roles.",
      "All include the assistant with 50 shared requests per month. Creating scheduled employees differs from creating login users."
    ],
    "adminOnly": false
  },
  {
    "tab": "settings",
    "title": "Cambiar plan, confirmar y gestionar suscripción",
    "titleEn": "Change plans, confirm and manage subscription",
    "text": "El propietario cambia de plan o cancela desde Configuración → Suscripción con el proveedor indicado.",
    "textEn": "The owner changes plans or cancels through the provider shown in Settings → Subscription.",
    "details": [
      "Apple App Store. En iPhone o iPad, pulse Cambiar plan para abrir las opciones de Apple. Para desactivar la renovación, pulse Cancelar suscripción y complete la confirmación en Apple. Consulte allí cuándo entra en vigor el cambio.",
      "Google Play. En Android, pulse Cambiar plan, elija un paquete disponible y confirme el cambio en Google Play. Cancelar suscripción abre la gestión de la tienda. Revise allí el precio y la fecha efectiva.",
      "Lemon Squeezy. En la web de UnoMesa, elija el nuevo plan y período en Suscripción y revise la confirmación. Para cancelar, abra Cancelar suscripción y complete el trámite en el portal. Si aparece Próximo cambio disponible, consulte la hora indicada antes de volver a cambiar de plan.",
      "Al cancelar la renovación se conserva el acceso hasta el fin del período pagado. Si el proveedor programa un cambio para la próxima renovación, el plan vigente sigue hasta la fecha indicada. Si vuelve a contratar tras el vencimiento, use el proveedor original."
    ],
    "detailsEn": [
      "Apple App Store. On iPhone or iPad, select Change plan to open Apple’s options. To turn off renewal, select Cancel subscription and confirm with Apple. Check when the change takes effect in Apple’s confirmation.",
      "Google Play. On Android, select Change plan, choose an available package and confirm with Google Play. Cancel subscription opens the store’s management screen. Review the price and effective date there.",
      "Lemon Squeezy. On the UnoMesa website, choose the new plan and billing period under Subscription and review the confirmation. To cancel, open Cancel subscription and finish in the portal. If Next change available is shown, check the displayed time before making another change.",
      "When renewal is canceled, access continues through the paid period. If the provider schedules a change for the next renewal, the current plan continues until the indicated date. After expiry, subscribe again through the original provider."
    ],
    "adminOnly": true
  },
  {
    "tab": null,
    "title": "Prueba, acceso restringido y recuperación de conexión",
    "titleEn": "Trial, restricted access and reconnecting",
    "text": "La prueba del proyecto nuevo dura diez días sin tarjeta.",
    "textEn": "The new-project trial lasts ten days without a card.",
    "details": [
      "Al vencer los 10 días sin pago confirmado se bloquea el acceso a los módulos y datos, también para los invitados. El propietario puede escoger y pagar un plan desde la pantalla de bloqueo; los invitados deben contactar al propietario. Guarde respaldos antes de que termine la prueba. El bloqueo no borra datos en ese momento; sigue vigente la política de conservación y se muestra la fecha de eliminación programada cuando corresponda.",
      "El contador muestra días, horas y minutos restantes, con Elegir plan y, durante las últimas 48 horas, Activar plan. No se cobra automáticamente al terminar una prueba sin tarjeta. Solo el propietario administra pagos; los restaurantes exentos conservan el acceso sin vencimiento.",
      "Un error de conexión no demuestra que se borraron datos. Revise conexión y filtros; compruebe si una operación ya se guardó antes de repetirla.",
      "Cuando las actualizaciones en tiempo real están habilitadas, los cambios del equipo se sincronizan. Si aparece un aviso de cambios recientes, revise el registro antes de guardar un borrador."
    ],
    "detailsEn": [
      "When the 10-day trial expires without confirmed payment, modules and data are locked for the owner and invited users. The owner can choose and pay for a plan on the locked screen; invited users must contact the owner. Save backups before the trial ends. Locking does not delete data at that moment; the retention policy still applies and the scheduled deletion date is displayed when applicable.",
      "The timer shows days, hours and minutes left, with Choose a plan and, during the final 48 hours, Activate a plan. A no-card trial does not automatically charge when it ends. Only the owner manages payments; exempt restaurants retain access without expiry.",
      "A connection error does not prove data was deleted. Check connection and filters; check whether an operation already saved before repeating it.",
      "When real-time updates are enabled, team changes synchronize. If a recent-changes warning appears, review the record before saving a draft."
    ],
    "adminOnly": false
  },
  {
    "tab": null,
    "title": "Alcance del asistente y funciones no disponibles",
    "titleEn": "Assistant scope and unavailable features",
    "text": "El asistente explica controles y procedimientos de UnoMesa.",
    "textEn": "The assistant explains UnoMesa controls and procedures.",
    "details": [
      "Puede explicar campos, cálculos, permisos, estados, catálogos, reportes y pasos de configuración documentados. No ve sus registros ni su pantalla.",
      "No puede guardar, borrar, enviar mensajes, cobrar, cambiar planes ni obtener una lista real de sus clientes. Haga esas acciones en sus módulos con sus permisos.",
      "La navegación actual contiene Reservaciones, Clientes, Cotizaciones, Buzón de solicitudes, Horarios, Reportes y Configuración. No prometa POS, inventario, contabilidad, nómina, campañas automáticas como módulos disponibles. El plano de mesas está dentro de Reservaciones, disponible en todos los planes."
    ],
    "detailsEn": [
      "It can explain documented fields, calculations, permissions, statuses, catalogs, reports and configuration steps. It cannot see your records or screen.",
      "It cannot save, delete, send messages, charge, change plans or retrieve your actual customer list. Perform actions in their modules with your permissions.",
      "Current navigation contains Reservations, Customers, Quotes, Request inbox, Schedules, Reports and Settings. Do not promise POS, inventory, accounting, payroll, automatic campaigns as available modules. Floor plan is inside Reservations, available in all plans."
    ],
    "adminOnly": false
  }
,
{
  "tab": null,
  "title": "Registrarse e ingresar con Google",
  "titleEn": "Register and sign in with Google",
  "text": "Google permite entrar a UnoMesa con su cuenta verificada.",
  "textEn": "Google lets you enter UnoMesa with your verified account.",
  "details": [
    "Seleccione Continuar con Google y elija la cuenta correcta. Un registro nuevo abre el dashboard con 10 días de prueba Advanced; no necesita completar primero todos los datos del restaurante.",
    "El administrador puede completar nombre y datos de contacto en Configuración → General. Inicio rápido es un recorrido opcional por las funciones principales; desaparece al completarlo.",
    "Si ya tiene acceso a un restaurante, ingresar vuelve a su cuenta existente; no inicia otra prueba. UnoMesa no conoce ni cambia su contraseña de Google. Para disponer también de una contraseña de UnoMesa, abra Configuración → Cuenta."
  ],
  "detailsEn": [
    "Select Continue with Google and choose the correct account. A new registration opens the dashboard with a 10-day Advanced trial; restaurant details can be completed afterward.",
    "Administrators can complete name and contact details in Settings → General. Quick start is an optional tour of the main features and disappears when completed.",
    "If you already have restaurant access, sign-in returns to that account; it does not start another trial. UnoMesa does not know or change your Google password. To also set a UnoMesa password, open Settings → Account."
  ],
  "adminOnly": false
},
{
  "tab": "settings",
  "title": "Crear o cambiar contraseña desde Cuenta",
  "titleEn": "Create or change a password in Account",
  "text": "Abra Configuración → Cuenta para gestionar su propia contraseña.",
  "textEn": "Open Settings → Account to manage your own password.",
  "details": [
    "Crear contraseña aparece para cuentas de Google sin contraseña de UnoMesa; si ya tiene una, aparece Cambiar contraseña. Es una contraseña independiente de Google y puede seguir entrando con Google.",
    "Escriba Nueva contraseña y Confirmar nueva contraseña con el mismo valor. Use entre 8 y 128 caracteres, con mayúscula, minúscula, número y símbolo. Pulse Crear contraseña o Cambiar contraseña para guardar.",
    "Si la pantalla lo solicita, confirme su contraseña actual de UnoMesa o use Enviar código de verificación y escriba el código recibido por correo. Complete primero los dos pasos de UnoMesa si están activados.",
    "Cada usuario, incluido Solo lectura, gestiona su propia contraseña; no cambia la de otra persona. Cancelar descarta lo escrito. Si no puede ingresar, use la recuperación de contraseña de la pantalla de acceso para su contraseña de UnoMesa; la de Google se recupera en Google."
  ],
  "detailsEn": [
    "Create password appears for Google accounts without a UnoMesa password; otherwise Change password appears. It is separate from Google, and you can continue signing in with Google.",
    "Enter the same value in New password and Confirm new password. Use 8–128 characters with uppercase, lowercase, a number and a symbol. Select Create password or Change password to save.",
    "If prompted, confirm your current UnoMesa password or select Send verification code and enter the code received by email. Complete UnoMesa two-step verification first if enabled.",
    "Each user, including Read-only, manages their own password, never another user’s. Cancel discards the entered text. If you cannot sign in, use password recovery on the sign-in screen for your UnoMesa password; recover your Google password through Google."
  ],
  "adminOnly": false
},
{
  "tab": null,
  "title": "Confirmaciones flotantes de guardado",
  "titleEn": "Floating save confirmations",
  "text": "Una operación completada puede mostrar una confirmación arriba de la pantalla.",
  "textEn": "A completed operation can show confirmation at the top of the screen.",
  "details": [
    "Avisos como Configuración guardada o Contraseña creada flotan arriba y desaparecen aproximadamente a los 5 segundos. Puede cerrarlos con la X.",
    "El temporizador se pausa mientras coloca el cursor encima o enfoca el aviso. Que el mensaje desaparezca no deshace el guardado.",
    "Los errores permanecen junto a la operación para corregirlos. Los avisos de cotizaciones son seguimiento del evento, no confirmaciones de guardado."
  ],
  "detailsEn": [
    "Messages such as Settings saved or Password created float at the top and disappear after about 5 seconds. Close them with X.",
    "The timer pauses while you hover over or focus the notification. Its disappearance does not undo the save.",
    "Errors remain beside the operation so you can correct them. Quote reminders are event follow-up, not save confirmations."
  ],
  "adminOnly": false
},
{
  "tab": "reports",
  "title": "Filtros, búsqueda, Excel e impresión de reportes",
  "titleEn": "Report filters, search, Excel and printing",
  "text": "Seleccione el reporte, el rango de fechas y la búsqueda; Actualizar vuelve a consultar.",
  "textEn": "Select the report, date range and search; Refresh reloads the information.",
  "details": [
    "La fecha inicial no puede ser posterior a la final. Conversión, cancelación, demanda, saldos, anticipación y comparación admiten hasta 366 días. Las fechas son del evento, salvo Empleados, que usa la fecha programada.",
    "Cambiar filtros vuelve a la primera página y oculta las filas anteriores mientras carga. Si falla una consulta, verá un error; use Actualizar para reintentar. La búsqueda filtra los valores del reporte; no recalcula los porcentajes de cada grupo.",
    "Excel exporta todas las filas filtradas del desglose y conserva los importes numéricos. El archivo incluye Resumen, Desglose y Criterios. Buscar o cambiar de página conserva los indicadores del período completo. La impresión respeta el formato de hora del restaurante.",
    "Excel admite hasta 10,000 filas y la impresión hasta 2,000, con límite de 20 MB. Las consultas de empleados, clientes frecuentes, pendientes y búsqueda también pueden requerir acortar fechas si superan 10,000 registros de origen. Un límite muestra error, nunca un reporte parcial presentado como completo."
  ],
  "detailsEn": [
    "The start date cannot be after the end date. Conversion, cancellations, demand, balances, lead time and comparison accept up to 366 days. Dates refer to events, except Employees, which uses scheduled dates.",
    "Changing filters returns to the first page and hides previous rows while loading. Failed queries show an error; use Refresh to retry. Search filters report values; it does not recalculate each group’s percentages.",
    "Excel exports all filtered breakdown rows and preserves numeric amounts. The workbook includes Summary, Breakdown and Criteria. Searching or changing page keeps the indicators for the whole period. Printing respects the restaurant’s time format.",
    "Excel accepts up to 10,000 rows and printing up to 2,000, with a 20 MB limit. Employee, frequent-customer, pending and search queries may also require shorter dates above 10,000 source records. A limit produces an error, never an incomplete report presented as complete."
  ],
  "adminOnly": true
},
  {
    "tab": "reservations", "title": "Deslizar para ver las reservaciones del día", "titleEn": "Swipe to view the day’s reservations",
    "text": "En iOS y Android, deslice a la izquierda sobre la cabecera del plano para abrir la lista del día seleccionado.",
    "textEn": "On iOS and Android, swipe left on the floor plan header to open the selected day’s list.",
    "details": ["El botón de reservaciones de la cabecera y el tirador del borde derecho abren la misma lista. Incluye los mismos registros de esa fecha que el listado normal, de todos los salones y niveles y sin mesa. Use la búsqueda para encontrar una reservación.", "El panel se abre desde la derecha sin reducir el mapa ni cambiar su fecha, área o nivel. Las tarjetas y sus opciones son las mismas del listado normal: toque una para ver los datos, pendientes, cotización, editar o enviar a papelera según sus permisos. Al cerrar los detalles regresa a la misma lista. Cierre el listado con X, tocando fuera o deslizando a la derecha sobre el título.", "Deslizar a la derecha sobre la cabecera abre solamente el menú principal. Sobre la barra de fecha del listado o del plano, deslice a la izquierda para avanzar un día y a la derecha para retroceder. Este gesto no abre el menú ni la lista lateral, y solo cambia la consulta, no las fechas guardadas de los eventos. Toque la fecha para usar el calendario; en el plano el botón abre Fecha y filtros. Se conservan las flechas y Hoy. Dentro del mapa, arrastrar y pellizcar conservan el movimiento y zoom. Con una asignación o edición de plano pendiente se conserva el panel de trabajo; el gesto no descarta cambios."],
    "detailsEn": ["The reservations button in the header and right-edge handle open the same list. It includes the same records for that date as the normal list, across all rooms and levels and unassigned reservations. Use search to find a reservation.", "The panel opens from the right without shrinking the map or changing its date, area or level. Cards and options are the same as the normal list: tap one for details, pending items, quotes, editing or trash according to your permissions. Closing the details returns to the same list. Close the list with X, tap outside or swipe right over the title.", "Swiping right on the header opens only the main menu. On the list or floor plan date bar, swipe left for the next day or right for the previous day. This gesture does not open the menu or side list and only changes the viewed day, not saved event dates. Tap the date to use the calendar; the floor plan date button opens Date and filters. Arrows and Today remain available. Inside the map, dragging and pinching keep their pan and zoom. During a pending assignment or layout edit, the work panel is retained; the gesture never discards changes."],
    "adminOnly": false
  },
  {
    "tab": "reservations",
    "title": "Compartir el comprobante de una reservación como imagen",
    "titleEn": "Share a reservation receipt as an image",
    "text": "En una reservación guardada, abra Compartir comprobante para preparar una imagen PNG para su cliente.",
    "textEn": "Open Share reservation receipt on a saved reservation to prepare a PNG for your guest.",
    "details": [
      "Revise la vista previa con los datos de la reserva. El comprobante toma el nombre, los colores y el logo disponible del restaurante.",
      "Si hay un anticipo registrado, marque Incluir anticipo para mostrar el importe en la imagen. La casilla comienza desmarcada. Cambiarla solo afecta este comprobante.",
      "Elija Compartir imagen para seleccionar el destinatario en su dispositivo, o Descargar PNG para guardar el archivo. Algunos dispositivos muestran Compartir o guardar PNG."
    ],
    "detailsEn": [
      "Review the reservation details in the preview. The receipt uses the restaurant’s name, colors and available logo.",
      "If the reservation has a recorded deposit, select Include deposit to show its amount on the image. It starts unchecked. The choice only affects this receipt.",
      "Select Share image to choose where to send it on your device, or Download PNG to save the file. Some devices show Share or save PNG."
    ],
    "adminOnly": false
  },
  {
    "tab": null,
    "title": "Configurar áreas, mesas, menús, empleados y turnos por primera vez",
    "titleEn": "Set up rooms, tables, menus, employees and shifts for the first time",
    "text": "Si una lista está vacía, revise el aviso del catálogo que necesita ese módulo.",
    "textEn": "If a list is empty, check the setup notice for the catalog used by that module.",
    "details": [
      "En Reservaciones puede faltar un área de eventos. En Mapa pueden faltar mesas. En Cotizaciones revise los menús y productos. Pulse Configurar en el aviso para ir a la sección correspondiente.",
      "En Horarios, áreas de trabajo, empleados y turnos tienen avisos independientes. Guarde al menos un elemento activo del tipo indicado. Al regresar al módulo, el aviso de ese catálogo desaparece.",
      "Si su rol solo puede consultar el catálogo, pida a la persona que administra el restaurante que lo configure."
    ],
    "detailsEn": [
      "Reservations may need an event area, the floor plan may need tables, and Quotes may need menus or products. Select Configure in the notice to open the corresponding settings.",
      "In Schedules, work areas, employees and shifts have separate notices. Save at least one active entry of the indicated type. On returning to the module, that catalog’s notice disappears.",
      "If your role can only view that catalog, ask the person who manages the restaurant to configure it."
    ],
    "adminOnly": false
  }
];
