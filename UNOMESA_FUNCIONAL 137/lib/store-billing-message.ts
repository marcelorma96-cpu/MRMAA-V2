const messages = {
  STORE_APPLE_PURCHASE_NOT_ALLOWED: ['Apple desactivó las compras en este dispositivo. Revisa las restricciones de compras en Ajustes.', 'Apple has disabled purchases on this device. Check your purchase restrictions in Settings.'],
  STORE_APPLE_NETWORK: ['No se pudo conectar con Apple. Cuando vuelva la conexión, UnoMesa comprobará el pago.', 'Could not connect to Apple. UnoMesa will check the payment when you reconnect.'],
  STORE_APPLE_LOCAL_TEST: ['Para verificar el pago con UnoMesa, abre la app desde TestFlight en tu iPhone.', 'To verify the payment with UnoMesa, open the app from TestFlight on your iPhone.'],
  STORE_TEST_RESTAURANT: ['Este restaurante no está habilitado para compras de prueba. Usa el restaurante de prueba autorizado o contacta a soporte de UnoMesa.', 'Test purchases are unavailable for this restaurant. Use the authorized test restaurant or contact UnoMesa support.'],
  STORE_ACCOUNT_MISMATCH: ['No pudimos confirmar que esta compra corresponda a este restaurante. Comprueba la cuenta que usas para comprar en la tienda.', 'We could not confirm that this purchase belongs to this restaurant. Check which account you use for store purchases.'],
  STORE_APPLE_IDENTITY: ['No pudimos confirmar la cuenta de facturación de este restaurante. Contacta a soporte de UnoMesa con el código que aparece aquí.', 'We could not confirm the billing account for this restaurant. Contact UnoMesa support with the code shown here.'],
  STORE_APPLE_MULTIPLE_ACTIVE: ['Apple aún mantiene otra suscripción para este restaurante. Revisa tus suscripciones en Apple y contacta a soporte de UnoMesa antes de volver a pagar.', 'Apple still has another subscription for this restaurant. Check your Apple subscriptions and contact UnoMesa support before paying again.'],
  STORE_APPLE_FIRST_SETUP: ['UnoMesa está pendiente de configurar el primer pago en Apple. Contacta a soporte con el código UM-AP-FIRST-SETUP.', 'UnoMesa needs to finish setting up the first Apple purchase. Contact support with the code UM-AP-FIRST-SETUP.'],
  STORE_APPLE_FIRST_PENDING: ['Hay una compra abierta en Apple. Revisa las aprobaciones pendientes y restaura la compra en el dispositivo Apple que usaste.', 'An Apple purchase is still open. Check pending approvals and restore the purchase on the Apple device you used.'],
  STORE_APPLE_FINISH_RETRY: ['Apple confirmó que la compra de prueba anterior terminó. Pulsa Restaurar compras para completar la sincronización antes de elegir otro plan.', 'Apple confirmed the earlier test purchase ended. Select Restore purchases to finish syncing before choosing another plan.'],
  STORE_APPLE_SYNC_PENDING: ['Estamos esperando que Apple actualice el estado de esta compra. Puedes volver a verificarla sin pagar de nuevo.', 'We are waiting for Apple to update this purchase. You can check it again without another payment.'],
  STORE_APPLE_SERVICE_AUTH: ['Apple no autorizó a UnoMesa a verificar la compra. Contacta a soporte de UnoMesa con este código.', 'Apple did not authorize UnoMesa to verify the purchase. Contact UnoMesa support with this code.'],
  STORE_APPLE_LOOKUP: ['No pudimos verificar la compra con Apple. Si ya la confirmaste, pulsa Verificar compra sin volver a pagar.', 'We couldn’t verify the purchase with Apple. If you already confirmed it, select Check purchase without paying again.'],
  STORE_UNAVAILABLE: ['No pudimos verificar la compra con la tienda en este momento. Si ya la confirmaste, comprueba su estado antes de pagar de nuevo.', 'We could not verify the purchase with the store right now. If you already confirmed it, check its status before paying again.'],
  STORE_PLAY_SHEET_NOT_OPENED: ['Google Play no abrió la ventana de pago. Vuelve a cargar los planes para intentarlo de nuevo.', 'Google Play did not open the payment sheet. Reload the plans to try again.'],
  STORE_PLAY_TEST_PURCHASE: ['Google Play identificó esta compra como una prueba. El plan de producción requiere una compra real. Si ves un cargo en tu historial de pedidos de Google Play, contacta a soporte de UnoMesa con el número de pedido.', 'Google Play marked this purchase as a test. A production plan requires a real purchase. If you see a charge in your Google Play order history, contact UnoMesa support with the order number.'],
  STORE_APPLE_SHEET_NOT_OPENED: ['Apple no abrió la ventana de pago. Esta versión de UnoMesa no pudo identificar la suscripción. Actualiza UnoMesa y vuelve a seleccionar el plan.', 'Apple did not open the payment sheet. This version of UnoMesa could not identify the subscription. Update UnoMesa and select your plan again.'],
  STORE_APPLE_MANAGE: ['Puedes cambiar el plan en Ajustes → tu nombre → Suscripciones → UnoMesa. Después vuelve a UnoMesa y pulsa Actualizar estado.', 'You can change plans in Settings → your name → Subscriptions → UnoMesa. Then return to UnoMesa and select Refresh status.'],
  STORE_APPLE_MANAGE_SANDBOX: ['Puedes gestionar esta compra de prueba en Ajustes → Desarrollador → Cuenta Sandbox de Apple → Gestionar. Después vuelve a UnoMesa y pulsa Actualizar estado.', 'You can manage this test purchase in Settings → Developer → Sandbox Apple Account → Manage. Then return to UnoMesa and select Refresh status.'],
  STORE_APPLE_GROUP_CONFLICT_TEST: ['La cuenta de prueba de Apple tiene una suscripción activa. Su identificador de compra es distinto del que espera este restaurante. Comprueba qué cuenta de compras usa TestFlight. Si ya pagaste, abre Ayuda con una compra → Restaurar compras en el restaurante original.', 'This Apple test account has an active subscription. Its purchase identifier differs from the one expected for this restaurant. Check which purchase account TestFlight is using. If you already paid, open Help with a purchase → Restore purchases in the original restaurant.'],
  STORE_APPLE_GROUP_CONFLICT_LIVE: ['La cuenta de Apple tiene una suscripción activa de UnoMesa. Su identificador de compra es distinto del que espera este restaurante. Revisa tu cuenta de compras de Apple. Si ya pagaste, abre Ayuda con una compra → Restaurar compras en el restaurante original.', 'This Apple account has an active UnoMesa subscription. Its purchase identifier differs from the one expected for this restaurant. Check your Apple purchase account. If you already paid, open Help with a purchase → Restore purchases in the original restaurant.'],
  STORE_APPLE_GROUP_UNKNOWN: ['UnoMesa no pudo verificar el estado o el restaurante de una suscripción de Apple para este plan. Revisa tus suscripciones de Apple. Si esperabas poder comprar, contacta a soporte de UnoMesa.', 'UnoMesa could not verify the status or restaurant of an Apple subscription for this plan. Check your Apple subscriptions. If you expected to be able to buy, contact UnoMesa support.'],
  STORE_APPLE_BILLING_RETRY: ['Apple está intentando renovar una suscripción de UnoMesa. Revisa el pago y el estado de esa suscripción en Apple antes de elegir otro plan.', 'Apple is retrying payment for a UnoMesa subscription. Check payment and subscription status with Apple before choosing another plan.'],
  STORE_APPLE_ALREADY_ACTIVE: ['Apple indica que este plan ya está activo. Consulta su estado en tus suscripciones de Apple. Si UnoMesa sigue mostrando el plan anterior, contacta a soporte para vincular la compra verificada.', 'Apple reports that this plan is already active. Check its status in your Apple subscriptions. If UnoMesa still shows your previous plan, contact support to reconcile the verified purchase.'],
  STORE_NEEDS_RESTORE: ['Ya hay una compra en la tienda. Restaura las compras con la cuenta de UnoMesa que usaste para suscribirte.', 'A store purchase already exists. Restore purchases with the UnoMesa account you used to subscribe.'],
  STORE_CURRENT: ['Este es tu plan actual.', 'This is your current plan.'],
  STORE_EXEMPT: ['Esta cuenta tiene acceso sin pagos.', 'This account has complimentary access.'],
  STORE_PROVIDER_CHANGED: ['Otro proveedor gestiona este restaurante. Si confirmaste la compra en Apple, revisa tus suscripciones de Apple y contacta a soporte de UnoMesa antes de volver a pagar.', 'Another provider manages this restaurant. If you confirmed an Apple purchase, check your Apple subscriptions and contact UnoMesa support before paying again.'],
  STORE_OTHER_PROVIDER: ['Gestiona la suscripción con el proveedor donde la contrataste.', 'Manage your subscription with the original payment provider.'],
  STORE_TEAM_LIMIT: ['La cantidad de usuarios de tu equipo supera el límite de este plan.', 'Your team has more users than this plan allows.'],
  BRANCH_ARCHIVE_FIRST: ['Archiva primero las sucursales que exceden el nuevo paquete.', 'Archive the locations that exceed the new package first.'],
  STORE_PURCHASE_CANCELLED: ['La compra se canceló.', 'The purchase was cancelled.'],
  STORE_PENDING: ['Hay un pago pendiente. Revisa su estado en la tienda antes de cambiar de plan.', 'A payment is pending. Check its status in the store before changing plans.'],
  STORE_NOT_CONFIGURED: ['Las compras aún no están disponibles. Contacta a soporte de UnoMesa.', 'Purchases are not available yet. Contact UnoMesa support.'],
  STORE_DISABLED: ['Las compras en esta tienda aún no están disponibles.', 'Purchases are not available in this store yet.'],
  STORE_ITEM_UNAVAILABLE: ['Este plan no está disponible en la tienda. Vuelve a cargar los planes.', 'This plan is unavailable in the store. Reload the plans.'],
  STORE_BUSY: ['Hay una operación en curso. Espera unos segundos.', 'An operation is already in progress. Wait a few seconds.'],
  STORE_SIGN_IN: ['Inicia sesión de nuevo.', 'Please sign in again.'],
  STORE_MFA: ['Completa la verificación en dos pasos para continuar.', 'Complete two-step verification to continue.'],
  STORE_OWNER_ONLY: ['Solo el propietario puede gestionar la suscripción.', 'Only the account owner can manage the subscription.'],
  STORE_RATE_LIMIT: ['Demasiados intentos. Espera un minuto e inténtalo de nuevo.', 'Too many attempts. Wait a minute and try again.'],
  STORE_NO_PURCHASES: ['No se encontraron compras para esta cuenta de UnoMesa. Revisa tu cuenta de la tienda.', 'No purchases were found for this UnoMesa account. Check your store account.'],
  STORE_BILLING_READ_TIMEOUT: ['No se pudo consultar tu cuenta a tiempo. Comprueba tu conexión y vuelve a intentarlo.', 'Your account check timed out. Check your connection and try again.'],
  STORE_TIMEOUT: ['La tienda no respondió. Si confirmaste un pago, comprueba su estado antes de pagar de nuevo.', 'The store did not respond. If you confirmed a payment, check its status before paying again.'],
  STORE_VERIFICATION: ['No se pudo verificar la compra. Comprueba el estado antes de volver a pagar.', 'The purchase could not be verified. Check its status before paying again.'],
  STORE_CATALOG_UNAVAILABLE: ['No se pudieron cargar los planes. Revisa tu conexión y vuelve a cargarlos.', 'The plans could not be loaded. Check your connection and reload them.'],
  STORE_OPERATION_FAILED: ['No se pudo completar la operación. Si confirmaste un pago, comprueba su estado antes de pagar de nuevo.', 'The operation could not be completed. If you confirmed a payment, check its status before paying again.'],
} as const;

type MessageCode = keyof typeof messages;
const legacy = new Map<string, MessageCode>([
  ['Las compras de prueba requieren un restaurante de pruebas autorizado.', 'STORE_TEST_RESTAURANT'],
  ['Esta compra pertenece a otra cuenta o entorno.', 'STORE_ACCOUNT_MISMATCH'],
  ['Esta cuenta está exenta de pago.', 'STORE_EXEMPT'],
  ['Este ya es su paquete actual.', 'STORE_CURRENT'],
  ['El plan no admite todos los usuarios de su equipo.', 'STORE_TEAM_LIMIT'],
  ['Resuelva el pago pendiente en la tienda antes de cambiar de paquete.', 'STORE_PENDING'],
  ['Gestione la suscripción con el proveedor donde la contrató.', 'STORE_OTHER_PROVIDER'],
  ['Inicie sesión nuevamente.', 'STORE_SIGN_IN'],
  ['Complete la verificación en dos pasos para continuar.', 'STORE_MFA'],
  ['Solo el administrador principal puede gestionar la suscripción.', 'STORE_OWNER_ONLY'],
  ['Hay una operación en curso. Espere unos segundos.', 'STORE_BUSY'],
  ['Ya hay una compra en curso.', 'STORE_BUSY'],
  ['A purchase is already in progress.', 'STORE_BUSY'],
  ['Ya hay una suscripción en esta cuenta de Apple. Use Restaurar compras.', 'STORE_NEEDS_RESTORE'],
  ['A subscription already exists for this Apple account. Use Restore purchases.', 'STORE_NEEDS_RESTORE'],
  ['Ya existe una compra en esta cuenta de Google. Use Restaurar compras.', 'STORE_NEEDS_RESTORE'],
  ['A purchase already exists in this Google account. Use Restore purchases.', 'STORE_NEEDS_RESTORE'],
  ['Restaure la suscripción antes de cambiar el paquete.', 'STORE_NEEDS_RESTORE'],
  ['Restore your subscription before changing packages.', 'STORE_NEEDS_RESTORE'],
  ['Vuelva a cargar los planes antes de comprar.', 'STORE_ITEM_UNAVAILABLE'],
  ['Reload plans before purchasing.', 'STORE_ITEM_UNAVAILABLE'],
]);

export class StoreBillingError extends Error {
  constructor(readonly code: string, message?: string, readonly status?: number) { super(message); }
}

export function storeErrorCode(error: unknown, fallback: MessageCode = 'STORE_OPERATION_FAILED'): MessageCode {
  const issue = error as {code?: string; message?: string; status?: number} | null;
  if (issue?.code && Object.hasOwn(messages, issue.code)) return issue.code as MessageCode;
  return legacy.get(issue?.message || '') ?? (issue?.status === 401 ? 'STORE_SIGN_IN' : issue?.status === 429 ? 'STORE_RATE_LIMIT' : fallback);
}

export type AppleChainReference = 'UM-AP-CHAIN' | 'UM-AP-CHAIN-TEST' | 'UM-AP-CHAIN-OTHER' | 'UM-AP-CHAIN-OTHER-TEST';

export function appleTokenMismatch(error: unknown): boolean {
  if (storeErrorCode(error) !== 'STORE_ACCOUNT_MISMATCH') return false;
  const detail = (error as {message?: string} | null)?.message;
  return typeof detail === 'string' && /\bUM-AP-TOKEN(?![A-Z0-9-])\b/.test(detail);
}

export function appleClaimReference(error: unknown): 'UM-AP-CLAIM' | 'UM-AP-CLAIM-TEST' | undefined {
  if (storeErrorCode(error) !== 'STORE_ACCOUNT_MISMATCH') return;
  const detail = (error as {message?: string} | null)?.message;
  if (typeof detail !== 'string') return;
  return detail.match(/\bUM-AP-CLAIM(?:-TEST)?(?![A-Z0-9-])\b/)?.[0] as 'UM-AP-CLAIM' | 'UM-AP-CLAIM-TEST' | undefined;
}

export function appleChainReference(error: unknown): AppleChainReference | undefined {
  if (storeErrorCode(error) !== 'STORE_ACCOUNT_MISMATCH') return;
  const detail = (error as {message?: string} | null)?.message;
  if (typeof detail !== 'string') return;
  return detail.match(/\bUM-AP-CHAIN(?:-OTHER)?(?:-TEST)?(?![A-Z0-9-])\b/)?.[0] as AppleChainReference | undefined;
}

export function appleChainMessage(reference: AppleChainReference, english: boolean) {
  const confirmedOther = reference === 'UM-AP-CHAIN-OTHER' || reference === 'UM-AP-CHAIN-OTHER-TEST';
  const guidance = confirmedOther
    ? (english ? 'The current Apple subscription belongs to another UnoMesa restaurant. Open that restaurant to view the plan.'
               : 'La suscripción vigente de Apple pertenece a otro restaurante de UnoMesa. Abre ese restaurante para consultar el plan.')
    : (english ? 'Apple returned different UnoMesa account identifiers for this purchase and its subscription history. Check the account you used to purchase.'
               : 'Apple devolvió identificadores de cuenta de UnoMesa distintos para esta compra y su historial de suscripción. Comprueba la cuenta con la que compraste.');
  const next = reference.endsWith('-TEST')
    ? (english ? 'Check which Sandbox Apple Account TestFlight is using, and open the restaurant where you purchased the plan.'
               : 'Comprueba qué cuenta Sandbox de Apple usa TestFlight. Abre el restaurante donde compraste el plan.')
    : (english ? 'If you already have the right restaurant open, contact UnoMesa support with this code.'
               : 'Si ya tienes abierto el restaurante correcto, contacta a soporte de UnoMesa con este código.');
  return guidance + ' ' + next + ' (' + reference + ')';
}

export function appleStatusMessage(error: unknown, english: boolean, fallback: MessageCode = 'STORE_UNAVAILABLE') {
  if (storeErrorCode(error) !== 'STORE_APPLE_LOOKUP') return storeErrorMessage(error, english, fallback);
  return (english
    ? 'We couldn’t check your subscription status with Apple. Checking again won’t start a purchase.'
    : 'No pudimos consultar el estado de tu suscripción con Apple. Volver a consultar no inicia una compra.') + ' (UM-AP-LOOKUP)';
}

export function storeErrorMessage(error: unknown, english: boolean, fallback?: MessageCode) {
  const chain = appleChainReference(error);
  if (chain) return appleChainMessage(chain, english);
  if (appleTokenMismatch(error)) return (english
    ? 'We could not confirm this purchase for this restaurant. Check the restaurant and Apple purchase account before paying again.'
    : 'No pudimos confirmar esta compra para este restaurante. Comprueba el restaurante y la cuenta de compras de Apple antes de volver a pagar.') + ' (UM-AP-TOKEN)';
  const claim = appleClaimReference(error);
  if (claim === 'UM-AP-CLAIM-TEST') {
    return (english
      ? 'This TestFlight purchase is linked to another restaurant. Check which Apple account TestFlight is using. Open the restaurant where you bought the plan to use it.'
      : 'La compra que devolvió TestFlight está vinculada a otro restaurante. Comprueba qué cuenta de Apple usa TestFlight. Para usar el plan, abre el restaurante donde lo compraste.') + ' (' + claim + ')';
  }
  if (claim) {
    return (english
      ? 'UnoMesa could not link this Apple purchase to this restaurant. Check that you are using the intended restaurant and Apple purchase account. If both are correct, contact UnoMesa support with this code.'
      : 'UnoMesa no pudo vincular esta compra de Apple a este restaurante. Revisa el restaurante abierto y la cuenta de compras de Apple. Si ambos son correctos, contacta a soporte de UnoMesa con este código.') + ' (' + claim + ')';
  }
  const code = storeErrorCode(error, fallback);
  const message = messages[code][english ? 1 : 0];
  // Show only the public diagnostic reference, never the server or native payload.
  const detail = (error as {message?: string} | null)?.message;
  const reference = typeof detail === 'string' && detail.match(/\bUM-(?:S\d{2}|GP-[A-Z-]{1,32}|AP-(?:CLAIM|TOKEN|CHAIN|IDENTITY|OVERLAP|AUTH|LOOKUP|API|SIGNATURE|WRITE|VERIFY))\b/)?.[0];
  return reference ? message + ' (' + reference + ')' : message;
}
