# UnoMesa 113 · Stripe Managed Payments para la web

> **Actualización 114.** En Production, `BILLING_PROVIDER` sin definir ya selecciona Stripe para altas web sin proveedor. En la base de UnoMesa ya se verificó el SQL 98. Para publicar esta entrega seguí [la guía 114](00_LEER_PRIMERO_UNOMESA.md). Las instrucciones de activación de la 113 se conservan debajo como referencia histórica.

## Estado de la versión 113

La versión 113 se preparó sobre la 112. El código usa Stripe Checkout y el portal de clientes. Con la configuración actual los cobros web nuevos continúan en Lemon Squeezy. El archivo 98_STRIPE_WEB.sql queda pendiente de aplicar. La integración no requiere cambiar los binarios de iOS o Android.

Los identificadores de precio, la clave del servidor y la firma de los eventos cumplen funciones distintas. Copiar productos o clientes con la herramienta de migración de Lemon Squeezy no conecta la aplicación a la API de Stripe.

## Antes de publicar

1. En Stripe, elegí la cuenta de UnoMesa que tiene los siete precios de producción. Comprobá el estado de Managed Payments y la verificación del negocio. Revisá que las dos fichas de clientes en migración correspondan a la tienda y si hay suscripciones vigentes o cobros pendientes. Evitá usar el importador CSV para crear suscripciones duplicadas.
2. En Settings → Billing → Customer portal configurá el portal para consultar facturas, actualizar el método de pago y cancelar al final del período. Mantené desactivados los cambios de plan y cantidad en el portal. UnoMesa los gestiona verificando usuarios, sucursales y límites de tiempo.
3. En Workbench → Webhooks → Add destination elegí los eventos de tu cuenta (Your account) y eventos completos (Snapshot). Seleccioná los nueve eventos de abajo. La ruta es https://www.unomesa.com/api/billing/stripe y acepta POST. Si el servidor todavía tiene la versión anterior, dejá la creación del destino para el momento del despliegue.
4. Para la prueba previa usá una instancia local de Supabase aislada con el esquema de la aplicación, datos ficticios, credenciales de prueba y los siete precios del Sandbox. La integración de prueba solo permite Supabase en localhost o 127.0.0.1, fuera de Vercel. Para recibir eventos locales usá Stripe CLI en el Sandbox correcto con stripe listen --forward-to http://localhost:3000/api/billing/stripe y el secreto temporal que muestra ese proceso. Nunca reutilicés ese secreto en Production. En el entorno local configurá NEXT_PUBLIC_SITE_URL=http://localhost:3000 y BILLING_PROVIDER=stripe.
5. Probá una suscripción mensual y una anual, dos sucursales a US$90 al mes antes de impuestos, cambio de plan, reactivación, cancelación, renovación, rechazo, reintento y reapertura de una sesión. Verificá desde otra cuenta que la suscripción quede en el restaurante correcto. Un evento genérico sin una compra iniciada por UnoMesa solo comprueba la entrega. Las pruebas automatizadas del paquete no sustituyen esta prueba de punta a punta.

## Eventos del destino

| Grupo | Eventos |
| --- | --- |
| Checkout | `checkout.session.completed`, `checkout.session.expired` |
| Pagos diferidos | `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` |
| Facturas | `invoice.paid`, `invoice.payment_failed` |
| Suscripciones | `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` |

El servidor verifica la firma, el modo, la sesión, el intento del restaurante y la suscripción consultada a Stripe. Solo habilita el plan con suscripción activa y factura pagada que coincida con el cliente, el precio, la cantidad y el período. La página de regreso solo refresca el estado. Los avisos viejos vuelven a consultar el estado actual. La base de datos controla los duplicados y aplica los cambios de acceso y capacidad en la misma transacción.

## Configuración del proyecto mrmaa-v2 en Production

| Variable | Uso |
| --- | --- |
| STRIPE_SECRET_KEY | Secret del servidor. Clave restringida en modo Live. |
| STRIPE_WEBHOOK_SECRET | Secret de firma del destino Live que empieza con whsec_. |
| STRIPE_PRICE_BASIC_MONTHLY / STRIPE_PRICE_BASIC_YEARLY | US$25 por mes / US$250 por año |
| STRIPE_PRICE_INTERMEDIATE_MONTHLY / STRIPE_PRICE_INTERMEDIATE_YEARLY | US$45 por mes / US$450 por año |
| STRIPE_PRICE_ADVANCED_MONTHLY / STRIPE_PRICE_ADVANCED_YEARLY | US$55 por mes / US$550 por año |
| STRIPE_PRICE_BRANCHES_MONTHLY | Advanced mensual por volumen. A partir de 2 sucursales, US$45 por cada una. |
| BILLING_PROVIDER | Mantener sin definir o con lemon_squeezy hasta aprobar el cambio de cobros nuevos a stripe. |

Todos los precios son en dólares antes de impuestos. El plan de una sucursal usa Advanced mensual individual. La cuenta web de prueba de UnoMesa conserva su período gratuito hasta contratar y el pago confirmado inicia el período de cobro sin otra prueba en Stripe.

La clave restringida prevista permite escritura en Checkout Sessions, Customer Portal y Subscriptions. Permite lectura en Customers, Prices, Products e Invoices. Validá los permisos con una prueba de Sandbox equivalente. Si Stripe rechaza una operación, revisá la solicitud concreta en Workbench → Logs antes de ampliar permisos. Usá exclusivamente variables de servidor para ambas claves. Evitá pegarlas en mensajes, capturas o repositorios.

## Publicación por etapas cuando se autorice

1. Verificá el respaldo, las migraciones previas y cualquier cambio posterior a la 112. Para esta entrega se agrega únicamente 98_STRIPE_WEB.sql. El script crea un registro vacío de intentos y funciones de servidor. Conserva las tablas existentes y el control de proveedor original de la 86. No vuelvas a ejecutar todas las migraciones históricas.
2. Aplicá el SQL en la base de destino y publicá el proyecto con el proveedor web actual. Conservá las claves, los webhooks y la configuración de Lemon Squeezy, Google Play y Apple.
3. Con la ruta ya publicada, creá el destino Live. Guardá su Signing secret directamente en Vercel como STRIPE_WEBHOOK_SECRET, tipo Secret y solo Production. Hacé un nuevo despliegue para cargarlo manteniendo el proveedor actual. La ruta debe responder 400 a una petición POST sin firma. Un evento firmado válido debe recibir 2xx. Si hay entregas fallidas durante la configuración, revisalas y reenviá las que correspondan.
4. Revisá las pruebas, el estado de la migración y el portal. Solo al autorizar el cambio de nuevas ventas web, configurá BILLING_PROVIDER=stripe en Production y desplegá. Las cuentas actuales mantienen el proveedor de origen. Las cuentas de Lemon con historial, incluidas las vencidas, requieren una revisión separada antes de trasladar cualquier vínculo. No se vinculan por coincidencia de correo. Evitá compartir enlaces de pago sueltos, ya que no incluyen el intento de UnoMesa.
5. En la primera compra real autorizada verificá el evento invoice.paid y la suscripción activa, el acceso del restaurante y la cantidad de sucursales. Confirmá en Stripe que solo exista una suscripción para esa cuenta. Ante una discrepancia suspendé las ventas nuevas por Stripe y conciliá el pago antes de repetirlo.

## Operación y vuelta atrás

Para dirigir de nuevo las altas sin proveedor a Lemon Squeezy, restaurá BILLING_PROVIDER=lemon_squeezy y desplegá esta misma versión. Conservá las claves y el destino de Stripe para atender las suscripciones existentes y las sesiones abiertas. Nunca borres referencias de pago para liberar una cuenta. El cambio de proveedor predeterminado no cancela pagos ni suscripciones y no da de baja la tienda de Lemon.

Los reembolsos y las disputas se revisan en Stripe. Esta versión conserva el acceso según el estado comprobado de la suscripción y su factura. Si corresponde terminar el servicio, confirmá la cancelación en Stripe. La gestión del portal usa su configuración por defecto para la cuenta de UnoMesa.

## Comprobaciones técnicas

Con Node 24, ejecutá npm ci, node --test tests/stripe-web.test.cjs tests/stripe-web-sql.test.cjs y npm run build. Las pruebas del paquete utilizan valores ficticios, el SDK de Stripe, respuestas de prueba de la API y PostgreSQL local con PGlite. Para las pruebas opcionales de interfaz del archivo tests/apple-purchase-recovery-browser.test.cjs se necesita Playwright con Chromium y UNOMESA_RUN_BROWSER_TESTS=1.

Documentación oficial de Stripe sobre [Managed Payments](https://docs.stripe.com/payments/managed-payments/set-up), [portal y comunicaciones](https://docs.stripe.com/payments/managed-payments/how-it-works), [webhooks](https://docs.stripe.com/webhooks) y [suscripciones](https://docs.stripe.com/billing/subscriptions/webhooks).
