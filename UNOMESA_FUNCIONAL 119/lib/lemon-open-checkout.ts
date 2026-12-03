import { BillingError } from "./billing-server";
import { lemonRequest, lemonStoreId, lemonURL, requireTest } from "./lemon-squeezy";

export function checkoutReview(en: boolean) {
  return new BillingError(en
    ? "Select Refresh status to check the previous payment. If its link has expired or the result is still unknown, contact support with the restaurant name and approximate checkout time before paying again."
    : "Seleccione Actualizar estado para comprobar el pago anterior. Si el enlace venció o sigue sin conocerse el resultado, contacte a soporte con el nombre del restaurante y la hora aproximada antes de pagar de nuevo.",
  409, "WEB_CHECKOUT_REVIEW");
}

// The store lists orders newest first. Any recent order for this buyer might
// be processing. Its email alone never authorizes crediting a restaurant.
async function checkBuyerOrders(attempt: any, en: boolean) {
  const response = await lemonRequest("/orders", undefined, {
    "filter[store_id]": lemonStoreId(), "filter[user_email]": attempt.owner_email, "page[size]": "1",
  });
  if (!Array.isArray(response.data)) throw checkoutReview(en);
  if (!response.data.length) return;
  const order = requireTest(response.data[0], "orders");
  if (String(order.store_id) !== lemonStoreId() || order.user_email?.toLowerCase() !== attempt.owner_email.toLowerCase()
      || !(Date.parse(order.created_at) < Date.parse(attempt.created_at))) throw checkoutReview(en);
}

export async function inspectWebCheckout(attempt: any, owner: string, en: boolean) {
  if (attempt.owner_id !== owner || String(attempt.store_id) !== lemonStoreId() ||
      !attempt.checkout_id || !attempt.checkout_url || !attempt.owner_email || !Number.isFinite(Date.parse(attempt.created_at))) {
    throw checkoutReview(en);
  }
  try {
    const response = await lemonRequest(`/checkouts/${attempt.checkout_id}`);
    const attributes = requireTest(response.data, "checkouts");
    const custom = attributes.checkout_data?.custom;
    const expires = Date.parse(attributes.expires_at);
    if (String(response.data.id) !== String(attempt.checkout_id) || String(attributes.store_id) !== lemonStoreId() ||
        String(attributes.variant_id) !== String(attempt.variant_id) || custom?.mrmaa_checkout !== attempt.id ||
        custom?.restaurant_id !== attempt.restaurant_id || !Number.isFinite(expires)) throw checkoutReview(en);
    // Checkout expiration only invalidates the URL. It cannot establish that
    // no charge happened, even if no order was found under the original email.
    if (expires <= Date.now()) throw checkoutReview(en);
    await checkBuyerOrders(attempt, en);
    return lemonURL(attempt.checkout_url);
  } catch {
    throw checkoutReview(en);
  }
}
