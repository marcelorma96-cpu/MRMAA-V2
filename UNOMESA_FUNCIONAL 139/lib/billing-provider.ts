// Server-only boundary. Each adapter verifies provider signatures, prices, owner
// bindings, environment and paid invoices before updating entitlements in Supabase.
import { NextRequest, NextResponse } from "next/server";
import { BillingError, billingContext, requestBody, serverClients } from "./billing-server";
import * as stripe from "./billing-stripe-provider";
import * as lemon from "./billing-lemon-provider";
import { storeAdapter } from "./store-billing-server";
import { lemonURL } from "./lemon-squeezy";

export type BillingInput = { body: Record<string, any>; context: Awaited<ReturnType<typeof billingContext>> };
type Action = "checkout" | "change" | "portal" | "resume" | "refresh";
type PaymentAccount = { switch_started_at?: string | null; provider: string; mode: string; external_subscription_id: string | null; external_customer_id: string | null };
export type BillingProvider = {
  refresh: (req: NextRequest, input: BillingInput) => Promise<NextResponse>;
  resume: (req: NextRequest, input: BillingInput) => Promise<NextResponse>;
  checkout: (req: NextRequest, input: BillingInput) => Promise<NextResponse>;
  change: (req: NextRequest, input: BillingInput) => Promise<NextResponse>;
  portal: (req: NextRequest, input: BillingInput) => Promise<NextResponse>;
  webhook: (req: NextRequest) => Promise<NextResponse>;
  validateRedirect: (value: unknown) => string;
  canDelete: (account: PaymentAccount) => Promise<boolean>;
};
const providers: Readonly<Record<string, BillingProvider>> = {
  lemon_squeezy: { ...lemon, validateRedirect: lemonURL },
  stripe,
  apple: storeAdapter,
  google_play: storeAdapter,
};
export function paymentProvider(name: string): BillingProvider {
  if (!Object.hasOwn(providers,name)) throw new BillingError("Este proveedor de pago todavía no está disponible. Contacte a soporte.",503);
  return providers[name];
}
export function selectBillingProvider(bound: string | null | undefined, fallback = stripe.webBillingProvider()) {
  const name = bound || fallback;
  paymentProvider(name); // Never silently reroute an existing account or an unknown configuration.
  return name;
}
async function paymentAccount(admin: ReturnType<typeof serverClients>["admin"], restaurantId: string) {
  // Deployed schemas predating SQL 78 have no switch_started_at column.
  // The server reads this single billing row and only uses the typed fields below.
  const result = await admin.from("v2_payment_accounts").select("*").eq("restaurant_id",restaurantId).maybeSingle();
  if (result.error) throw new BillingError("No se pudo cargar la suscripción. Intente nuevamente.",503);
  return result.data as PaymentAccount | null;
}
export async function dispatchBilling(action: Action | "branches" | "cancelCheckout", req: NextRequest) {
  try {
    const body = await requestBody(req);
    const context = await billingContext(req,body.restaurant_id);
    const account = await paymentAccount(context.admin,context.restaurant.id);
    // SQL 25 backfills all legacy Lemon bindings; this fallback also protects a
    // legacy Stripe account until it is explicitly migrated by its operator.
    let bound = account?.provider || (context.restaurant.lemon_subscription_id ? "lemon_squeezy" : context.restaurant.stripe_subscription_id ? "stripe_legacy" : null);
    const webDefault = stripe.webBillingProvider();
    if ((account?.switch_started_at && !account.external_subscription_id) || (!bound && webDefault === "stripe")) {
      const origin = await context.admin.rpc("v2_management_provider", {p_restaurant:context.restaurant.id});
      if (origin.error && (webDefault === "stripe" || !["PGRST202","42883"].includes(origin.error.code))) throw origin.error;
      if (!origin.error) bound = origin.data as string | null;
    }
    const nativeOwner = bound === "apple" || bound === "google_play";
    if (action === "checkout" && nativeOwner) {
      throw new BillingError(body.language === "en" ? "Manage your subscription with the store where you started it."
        : "Gestione la suscripción con el proveedor donde la contrató.",409,"STORE_OTHER_PROVIDER");
    }
    const provider = selectBillingProvider(bound, webDefault);
    if (action === "cancelCheckout") {
      if (provider !== "stripe" || account?.provider !== "stripe" || account.switch_started_at)
        throw new BillingError("Actualice el estado antes de continuar.", 409, "STRIPE_STATE");
      return await stripe.cancelCheckout(req, { body, context });
    }
    const adapter = paymentProvider(provider);
    if (action === "branches" && provider !== "stripe" && provider !== "lemon_squeezy")
      throw new BillingError("Gestione el paquete con el proveedor original.",409,"STORE_OTHER_PROVIDER");
    const execute = action==="branches" ? (provider==="stripe" ? stripe.changeBranches : lemon.changeBranches) : adapter[action];
    const response = await execute(req,{body,context});
    response.headers.set("Cache-Control","no-store");
    if (response.ok) {
      const payload = await response.clone().json();
      if (payload.url) adapter.validateRedirect(payload.url);
    }
    return response;
  } catch (error) {
    return NextResponse.json({error: error instanceof BillingError ? error.message : "No se pudo completar la operación de pago. Intente nuevamente.",code:error instanceof BillingError ? error.code : "BILLING_UNAVAILABLE"}, { status: error instanceof BillingError ? error.status : 503, headers: {"Cache-Control":"no-store"} });
  }
}
export async function dispatchBillingWebhook(req: NextRequest) {
  try {
    // Keep the existing Lemon endpoint stable, even if the default for new
    // accounts changes. Future adapters receive their own explicit query value.
    const name = new URL(req.url).searchParams.get("provider") || "lemon_squeezy";
    const response = await paymentProvider(name).webhook(req);
    response.headers.set("Cache-Control","no-store");
    return response;
  } catch { return NextResponse.json({error:"Proveedor no disponible."},{status:503,headers:{"Cache-Control":"no-store"}}); }
}
export async function canDeleteBillingData(admin: ReturnType<typeof serverClients>["admin"], restaurantId: string) {
  const account = await paymentAccount(admin,restaurantId);
  if (!account) {
    // Only a checkout that is still open can delay housekeeping for an
    // unbound trial. A cancelled sheet or an expired hold is no obligation.
    const intent=await admin.from("v2_apple_checkout_intents").select("restaurant_id")
      .eq("restaurant_id",restaurantId).is("released_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
    return !intent.error && !intent.data;
  }
  if (!account.external_subscription_id) return false; // Pending or ambiguous payment: retain.
  return paymentProvider(account.provider).canDelete(account);
}
