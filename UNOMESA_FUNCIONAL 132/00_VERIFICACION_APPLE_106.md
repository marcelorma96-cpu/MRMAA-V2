# UnoMesa 106 · Verificación de compras de Apple

Este paquete completo parte de UnoMesa Vercel 105. Conserve los cambios propios posteriores. No ejecute SQL ni cambie las variables de facturación para esta corrección. El build 44 ya incluye la comunicación que se necesita. No se modifican el binario de iOS, Android ni los planes de la tienda.

## Para volver a verificar una compra ya confirmada

1. Revise que no haya cambios posteriores sin integrar en su rama. Pruebe el paquete con npm ci y npm run build en un Preview de Vercel. Verifique que el entorno realmente use las dependencias del archivo de bloqueo. El proyecto contiene Next.js 16.4.6. El entorno local de prueba disponía de 16.4.3, que mostró una alerta de seguridad.
2. Para que TestFlight reciba los cambios, publique el contenido de UNOMESA_FUNCIONAL en el proyecto web habitual y confirme que www.unomesa.com apunta al despliegue correcto. El Preview no sustituye el dominio que carga la app.
3. En el mismo iPhone, con la misma cuenta Sandbox y el mismo restaurante, vuelva a abrir UnoMesa. En Configuración → Suscripción pulse Verificar compra (Check purchase) una vez si sigue visible. Si ya se muestra el plan activo, no necesita repetir. Si el botón desapareció y falta el plan, use Ayuda con una compra → Restaurar compras. No borre el historial ni confirme otra compra mientras falte verificar la anterior.
4. Una compra Sandbox vigente debe mostrar el plan y habilitar la sesión de prueba. Si Apple confirma que concluyó el período y no hay renovación, se mantiene la prueba gratuita de UnoMesa mientras sea válida. No se concede una suscripción comercial ni se amplía artificialmente un período de Apple.
5. Si persiste el problema, anote hora local y código de la pantalla. Revise los eventos del mismo request en /api/billing/store en Vercel. No comparta recibos ni credenciales.

## Qué cambió

- Si falla la búsqueda del identificador enviado en ambos entornos, la app puede aportar la transacción de Sandbox firmada por Apple. El servidor valida la firma y comprueba el estado y la renovación firmados de Apple, incluido el mismo período y la identidad del restaurante. No basta con los datos del teléfono.
- Una operación Sandbox nueva y verificada puede reemplazar la referencia anterior de prueba cuando Apple devuelve 4040010 por la anterior, ambos registros del restaurante coinciden en su vencimiento y el período anterior terminó antes de la compra. No se borra el historial. Se mantienen los controles de producción y de titularidad.
- Si una compra de prueba ya venció antes del reintento, puede resolverse el intento coincidente con la evidencia firmada y sin conceder acceso vencido.
- Se reintenta la verificación de una compra recién confirmada o guardada hasta dos veces sin abrir otra hoja de pago. Una respuesta sin verificar no activa el plan.

## Diagnóstico sin datos personales

- UM-AP-CURRENT-LOOKUP indica que Apple no encontró el identificador consultado en Sandbox. Puede recuperarse si el comprobante del dispositivo y el estado de Apple coinciden.
- UM-AP-PRIOR-LOOKUP indica que faltó la referencia anterior y no se cumplieron las condiciones de reemplazo.
- UM-AP-PRIOR-SANDBOX-ELAPSED indica que la referencia anterior de prueba no estaba disponible y se comprobó el fin de su período registrado. Confirme el resultado de la operación posterior.
- Los registros antiguos con UM-AP-LOOKUP no distinguen estas etapas.

## Pruebas

Se reprodujeron el error de búsqueda y el conflicto al reintentar una compra ya vencida con la versión 105. Pasaron 335 pruebas de la batería de facturación y una prueba de integración adicional con PostgreSQL local, certificados de prueba y el verificador del SDK de Apple. Se omitieron cinco pruebas de navegador por falta de Chromium. TypeScript y compilación web local completados. No se probó una transacción en un iPhone físico ni se desplegó este paquete.

Para repetir las pruebas en una copia aislada, desde la carpeta del proyecto y con Bash y Node 24, ejecute

    npm ci
    node --test --test-concurrency=3 tests/{apple-*,billing-*,paid-mobile-trial-access,store-*,subscription-management,google-resubscribe,app-google-return,native-google,submission44*,google-ads}.test.cjs
    npm run build

Conserve la versión 105 para una reversión del código si el Preview revela un problema. No haga cambios manuales a las compras en Supabase.
