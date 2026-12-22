// Use the same Stripe URL policy before returning a link and before opening it.
// Checkout can use /c/pay/ or /g/pay/. Keep the provider's full URL, including its fragment.
export function isStripeDestination(url: URL): boolean {
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  if (url.hostname === "checkout.stripe.com")
    return /^\/(?:c|g)\/pay\/cs_(?:test|live)_[A-Za-z0-9_-]+\/?$/.test(url.pathname);
  return url.hostname === "billing.stripe.com" && url.pathname.startsWith("/p/session/");
}
