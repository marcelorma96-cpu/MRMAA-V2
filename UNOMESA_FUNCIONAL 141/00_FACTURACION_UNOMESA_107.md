# UnoMesa 107 · Suscripciones y avisos

7 de diciembre de 2026 · Paquete web completo basado en 106. Compatible con el código del build 44 de iOS. No requiere un nuevo binario móvil ni migraciones SQL para estos cambios. No se ha publicado desde esta revisión.

## Publicación

1. Compare con la rama actual de MRMAA-V2. La última revisión pública consultada en Vercel fue UNOMESA_FUNCIONAL 132, commit 2cb1807c637161e92ca90b89c2737dae9f946d72. El número de commit del repositorio y el número del ZIP se llevan por separado. No se pudo verificar el contenido íntegro del commit. Conserve cualquier cambio propio posterior al ZIP 106.
2. Integre el contenido de UNOMESA_FUNCIONAL en la raíz del proyecto, donde está package.json. El archivo incluye copias históricas de SQL. No las ejecute. Conserve las variables y el archivo de bloqueo de dependencias. Prepare un Preview antes de pasar a producción. Use un entorno de datos aislado para probar pagos.
3. En producción mantenga los modos de Apple, Google Play y Lemon Squeezy en live. Un Preview no actualiza la web que utiliza el iPhone. Tras comprobar el Preview, publique la versión revisada y confirme el dominio www.unomesa.com. Si hay una regresión, vuelva al despliegue anterior y revise las variables de entorno de ese despliegue. No modifique a mano transacciones ni períodos.

## Google Play · pendiente de confirmar en Google Cloud

La compra realizada en Android y los avisos posteriores son vías distintas. La web conserva la verificación del pago ante Google. Cuando faltan datos de autenticación de los avisos, la tarea periódica incluye compras ya registradas de Google Play en producción a partir de una hora desde el último chequeo, en lugar de seis. El proceso funciona por lotes y puede tardar más. No recupera por sí solo compras que nunca se registraron.

1. En https://console.cloud.google.com/cloudpubsub/subscription/list seleccione el proyecto del tema conectado a Play Console. Abra la suscripción push que entrega a https://www.unomesa.com/api/billing/google-play y confirme autenticación OIDC, entrega con envoltura JSON y los datos del token. No cree una segunda suscripción si ya hay una correcta.
2. Si no existe, en Play Console abra la app y busque la sección de notificaciones en tiempo real en la configuración de monetización. Identifique el tema. Si hace falta crearlo, permita a google-play-developer-notifications@system.gserviceaccount.com publicar solamente en ese tema con el rol Pub/Sub Publisher. Conecte el tema en Play Console y cree una suscripción push autenticada con el destino anterior. Use una cuenta de servicio dedicada al envío y configure la audiencia explícita. Revise los permisos de creación de tokens de Pub/Sub según la guía de Google.
3. En Vercel, proyecto mrmaa-v2, Settings → Environment Variables, entorno Production, introduzca los dos valores de la suscripción push. Para una instalación nueva con la audiencia igual al destino, use GOOGLE_PLAY_PUSH_AUDIENCE=https://www.unomesa.com/api/billing/google-play. Si ya existe una audiencia personalizada, copie exactamente ese valor. En GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT coloque el correo de la cuenta OIDC que firma los envíos. No use la cuenta publicadora de Google Play ni copie una clave privada. Después aplique las variables en un nuevo despliegue.
4. Pulse Send Test Message en Play Console. Verifique en Vercel un POST a /api/billing/google-play con HTTP 200 y UM-GP-TEST-RECEIVED. Un mensaje publicado en el tema sólo confirma el primer paso. Si aparece UM-S09 falta la audiencia y UM-S10 indica la cuenta de envío. Un 401 apunta a autenticación o identidad. El mensaje de prueba no cobra ni modifica planes. Pruebe además renovación y cancelación con una cuenta de prueba controlada.

## iPhone · verificación de una compra

El build 44 ya permite buscar la transacción firmada por el identificador exacto y por el producto. La web ahora envía esa pista a StoreKit cuando la tiene y conserva la búsqueda anterior. Ante STORE_APPLE_LOOKUP en una compra recién confirmada o guardada, hay hasta cinco reintentos con pausas de 1, 3, 7, 12 y 12 segundos. No se inicia otro intento automáticamente después de 45 segundos. Una consulta en curso puede tardar más. El servidor exige los comprobantes firmados, el proveedor, el período y la identidad del restaurante. Un rechazo de titularidad no activa el plan.

En TestFlight, vuelva a abrir la app después de publicar la web y use el mismo restaurante de prueba. Si quedó un pago pendiente, pulse Verificar compra sin volver a pagar. Compruebe que se abre el restaurante con el plan correcto, que el acceso se mantiene al reabrir mientras siga vigente y que al vencer el período de prueba de Apple se respeta el estado real del restaurante. Verifique también la primera compra de producción con una operación autorizada antes de dar el circuito comercial por validado.

La tarea periódica distingue una referencia de prueba vencida y sustituida cuando Apple responde 4040010 y ya consta otro original de prueba con una fecha posterior para ese restaurante. Se cuenta como historial, nunca como compra verificada. El proceso conserva el registro y lo vuelve a revisar en el ciclo normal. Errores de producción y comprobantes actuales siguen marcándose como fallidos. Los registros separan proveedor y entorno sin exponer recibos.

## Correo · diagnóstico después del despliegue

Cuando no hay períodos pagados con renovación cancelada por vencer en siete días, la tarea evita conexiones SMTP innecesarias. Conserva una comprobación de autenticación en los primeros cinco minutos de cada hora, sin enviar mensajes. Si hay candidatos, valida la conexión antes de reservar un aviso y vuelve a comprobar titular y fecha antes del envío. No reintenta automáticamente una entrega incierta.

En Vercel → Logs filtre por /api/billing/reminders y busque el primer chequeo horario. Una respuesta con smtp=idle significa que no había candidatos y no se probó el correo en esa ejecución.

| Registro | Acción |
| --- | --- |
| UM-MAIL-SMTP-OK | Conexión y autenticación correctas. Aún debe verificarse la recepción de un aviso de prueba autorizado. |
| UM-MAIL-SMTP_VERIFY con EAUTH o 535 | Revise el usuario de Gmail, la política de la cuenta y la contraseña de aplicación si corresponde. Actualice MRMAA_SMTP_PASSWORD únicamente en Vercel si se confirma el error. |
| UM-MAIL-SMTP_VERIFY con ETIMEDOUT, EDNS o ESOCKET | Revise conectividad, DNS y TLS para el host y puerto configurados. |
| UM-MAIL-CONFIG u ORIGIN | Revise remitente, dominio y variables de entorno. |
| UM-MAIL-CANDIDATES, CLAIM, RECHECK o FINISH | Revise permisos, funciones y acceso a Supabase antes de cambiar credenciales de correo. |
| UM-MAIL-SMTP_SEND | Revise permiso del remitente y entrega. Confirme el estado antes de reenviar para evitar duplicados. |

No comparta contraseñas, claves de servicio ni comprobantes de compra. La revisión no cambió credenciales ni envió correo a ningún cliente.

## Verificación local

La compilación local con Next.js 16.4.6 terminó correctamente. Se aprobaron 481 pruebas, sin fallos ni omisiones, incluyendo las de navegador.

Con Node 24 y las dependencias de package-lock.json, ejecute en Bash desde la raíz del proyecto.

    npm ci
    npm run build
    UNOMESA_RUN_BROWSER_TESTS=1 UNOMESA_BROWSER_EXECUTABLE=/ruta/al/ejecutable/chromium node --test --test-concurrency=3 tests/{apple-*,billing-*,paid-mobile-trial-access,store-*,subscription-management,google-resubscribe,app-google-return,native-google,submission44*,google-ads,production-hardening}.test.cjs

Las pruebas de navegador requieren Playwright y un ejecutable de Chromium disponibles en el entorno de pruebas. Se utilizaron servicios simulados, PostgreSQL local y comprobantes sintéticos. Estas pruebas no confirman una compra cobrada en las tiendas, la entrega de Pub/Sub ni un correo real.

## Referencias

- https://developer.android.com/google/play/billing/getting-ready
- https://cloud.google.com/pubsub/docs/authenticate-push-subscriptions
- https://developer.apple.com/help/app-store-connect/test-in-app-purchases/overview-of-testing-in-sandbox/
- https://nodemailer.com/smtp
- https://support.google.com/accounts/answer/185833
