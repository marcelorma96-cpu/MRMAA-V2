import Stripe from "stripe";
import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { BillingError, acquireBilling, releaseBilling, serverClients, strictRateLimit } from "./billing-server";
import { readBoundedText, RequestSafetyError } from "./server-scale";
import { assertBranchDowngrade } from "./branch-server";
import { planFor } from "./plans";
import { siteOrigin } from "./site-origin";
import {
  attemptOffer,
  checkPrice,
  inspectSubscription,
  invoiceSubscription,
  objectId,
  selectOffer,
  stripeURL,
  validateSession,
  type Attempt,
  type Offer,
} from "./stripe-catalog";
import type { BillingInput } from "./billing-provider";

type Admin = BillingInput["context"]["admin"];
type Lock = { admin: Admin; rid: string; token: string; stripe: Stripe; mode: Attempt["mode"] };
type Action = "checkout" | "cancelCheckout" | "refresh" | "portal" | "resume" | "change" | "branches";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const terminal = (a: Attempt) => a.state === "cancelled" || a.state === "expired";
const unavailable = () =>
  new BillingError(
    "No se pudo verificar el pago. Actualice el estado antes de volver a intentarlo.",
    503,
    "STRIPE_UNAVAILABLE",
  );
const conflict = () =>
  new BillingError("La suscripción cambió. Actualice el estado antes de continuar.", 409, "STRIPE_STATE");
export const validateRedirect = stripeURL;

// This selects only the default for unbound web checkouts. A missing Stripe
// credential must stop checkout rather than silently route a charge elsewhere.
export function webBillingProvider() {
  return process.env.BILLING_PROVIDER || (process.env.VERCEL_ENV === "production" ? "stripe" : "lemon_squeezy");
}

// No live keys in previews. A local Stripe test is possible only with a local database.
export function stripeMode(): Attempt["mode"] {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!/^whsec_\S+$/.test(process.env.STRIPE_WEBHOOK_SECRET || "")) throw unavailable();
  if (process.env.VERCEL_ENV === "production" && /^(rk|sk)_live_\S+$/.test(key)) return "live";
  if (
    !process.env.VERCEL_ENV &&
    /^(rk|sk)_test_\S+$/.test(key) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").hostname)
  )
    return "test";
  throw unavailable();
}
function service() {
  const mode = stripeMode();
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
    timeout: 6500,
    maxNetworkRetries: 1,
    telemetry: false,
  });
  return { mode, stripe };
}
function returnURL(language: string) {
  return siteOrigin("https://www.unomesa.com") + "/billing/return?lang=" + (language === "en" ? "en" : "es");
}
async function latest(admin: Admin, rid: string) {
  const result = await admin
    .from("v2_stripe_checkouts")
    .select("*")
    .eq("restaurant_id", rid)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (result.error) throw unavailable();
  return result.data as Attempt | null;
}
async function verifyOffer(l: Lock, offer: Offer, validateCapacity = false) {
  checkPrice(
    await l.stripe.prices.retrieve(offer.price, offer.volume ? { expand: ["tiers"] } : {}),
    offer,
    l.mode === "live",
  );
  if (!validateCapacity) return;
  await assertBranchDowngrade(l.admin, l.rid, offer.quantity);
  const members = await l.admin
    .from("v2_members")
    .select("user_id", { head: true, count: "exact" })
    .eq("restaurant_id", l.rid)
    .in("status", ["activo", "invitado"]);
  if (members.error || members.count === null) throw unavailable();
  if (members.count > planFor(offer.plan).users)
    throw new BillingError("El plan admite menos usuarios de los que tiene activos o invitados.", 409);
}
async function apply(
  l: Lock,
  a: Attempt,
  session: string | null,
  state: string,
  receipt: string,
  info?: ReturnType<typeof inspectSubscription>,
) {
  const offer = info?.offer || attemptOffer(a);
  const result = await l.admin.rpc("v2_stripe_apply", {
    p_id: a.id,
    p_lease: l.token,
    p_session: session,
    p_state: state,
    p_customer: info?.customer || null,
    p_subscription: info?.subscription || null,
    p_plan: offer.plan,
    p_cycle: offer.cycle,
    p_price: offer.price,
    p_quantity: offer.quantity,
    p_paid_until: info?.paidUntil || null,
    p_cancel: info?.cancelAtEnd || false,
    p_ended: info?.endedAt || null,
    p_receipt: hash(receipt),
  });
  if (result.error || !result.data) throw unavailable();
  return result.data;
}
async function reconcile(
  l: Lock,
  a: Attempt,
  receipt: string,
  expected?: { session?: string; subscription?: string },
) {
  if (a.mode !== l.mode || a.restaurant_id !== l.rid) throw conflict();
  const sessionId = a.session_id || expected?.session;
  if (!sessionId) throw unavailable();
  if (expected?.session && sessionId !== expected.session) throw conflict();
  let sid = a.subscription_id;
  let bound = a;
  if (!sid) {
    const session = await l.stripe.checkout.sessions.retrieve(sessionId);
    validateSession(session, a);
    if (session.status !== "complete") {
      if (expected?.subscription || (session.status !== "expired" && session.status !== "open"))
        throw unavailable();
      await apply(l, a, session.id, session.status, receipt);
      return {
        verified: false,
        reason: session.status,
        can_checkout: session.status === "expired",
        url: session.url,
      };
    }
    sid = objectId(session.subscription);
    const customer = objectId(session.customer);
    if (!sid || !customer) throw unavailable();
    bound = { ...a, customer_id: customer };
  }
  if (expected?.subscription && sid !== expected.subscription) throw conflict();
  const sub = await l.stripe.subscriptions.retrieve(sid, { expand: ["latest_invoice"] });
  if (sub.id !== sid) throw conflict();
  const info = inspectSubscription(sub, bound);
  if (info.state === "active") await verifyOffer(l, info.offer);
  const saved = await apply(l, a, sessionId, info.state, receipt, info);
  return {
    provider: "stripe",
    verified: info.state !== "processing",
    status: info.state,
    provider_status: sub.status,
    refunded: false,
    ends_at: info.paidUntil || info.endedAt,
    can_checkout: info.state === "cancelled",
    next_at: saved.next_at,
  };
}
export function sessionParams(a: Attempt, email?: string): Stripe.Checkout.SessionCreateParams {
  const metadata = { unomesa_attempt: a.id },
    url = returnURL(a.language);
  return {
    mode: "subscription",
    managed_payments: { enabled: true },
    client_reference_id: a.id,
    metadata,
    subscription_data: { metadata },
    line_items: [{ price: a.price_id, quantity: a.quantity }],
    ...(a.customer_id ? { customer: a.customer_id } : { customer_email: email }),
    success_url: url,
    cancel_url: url,
    locale: a.language,
    expires_at: Math.floor(Date.parse(a.expires_at) / 1000),
  };
}
// If the creation response was lost, a session may still exist at Stripe.
// Never clear the hold solely because time passed. Read the entire creation
// interval, and fail closed on a timeout, missing permission, or partial page.
async function recoverOpening(l: Lock, a: Attempt) {
  if (a.state !== "opening" || a.session_id) throw conflict();
  const cutoff = Math.ceil(Date.parse(a.expires_at) / 1000),
    now = Math.floor(Date.now() / 1000);
  const sessions = l.stripe.checkout.sessions.list({
    limit: 100,
    created: {
      gte: Math.floor(Date.parse(a.created_at) / 1000) - 300,
      lte: Math.min(now, cutoff + 300),
    },
  });
  for await (const session of sessions) {
    if (session.client_reference_id !== a.id) continue;
    validateSession(session, a);
    return reconcile(l, a, randomUUID(), { session: session.id });
  }
  if (now > cutoff + 300) {
    await apply(l, a, null, "expired", a.id);
    return {
      verified: true,
      provider: "stripe",
      can_checkout: true,
      provider_status: "expired",
      reason: "expired",
      url: null,
    };
  }
  return {
    verified: false,
    provider: "stripe",
    can_checkout: false,
    provider_status: "opening",
    reason: "opening",
    url: null,
  };
}
// Two steps: display the current offer, then expire only that same attempt.
// Never trust a session ID from the browser or release a hold on a timeout.
async function cancelCheckoutLocked(l: Lock, input: BillingInput, a: Attempt) {
  const { body, context: { user } } = input;
  const preview = body.confirmed === false && body.attempt_id === undefined;
  if (!preview && (body.confirmed !== true || body.attempt_id !== a.id)) throw conflict();
  if (a.restaurant_id !== l.rid || a.owner_id !== user.id || a.mode !== l.mode ||
      a.subscription_id || !["opening", "open", "expired"].includes(a.state)) throw conflict();

  const closed = { provider: "stripe", closed: true, can_checkout: true };
  if (a.state === "expired") return closed;
  if (!a.session_id) {
    const recovered = await recoverOpening(l, a);
    if ("reason" in recovered && recovered.reason === "expired") return closed;
    if (!("reason" in recovered) || recovered.reason !== "open") throw conflict();
    const saved = await latest(l.admin, l.rid);
    if (!saved || saved.id !== a.id || saved.restaurant_id !== l.rid || saved.owner_id !== user.id ||
        saved.mode !== l.mode || saved.subscription_id || saved.state !== "open") throw conflict();
    a = saved;
  }
  const id = a.session_id;
  if (!id) throw unavailable();
  const sessions = l.stripe.checkout.sessions;
  const read = async () => {
    const s = await sessions.retrieve(id);
    if (s.id !== id) throw conflict();
    validateSession(s, a);
    return s;
  };
  let session = await read();
  if (session.status === "open" && session.payment_status === "unpaid" && !session.subscription) {
    if (preview) {
      const { plan, cycle, quantity } = attemptOffer(a);
      return { provider: "stripe", attempt_id: a.id, plan, cycle, quantity };
    }
    try {
      session = await sessions.expire(id, {}, { idempotencyKey: "unomesa-expire-" + a.id });
    } catch {
      // Payment may have finished, or Stripe may have closed the session before a timeout.
      session = await read();
    }
    if (session.id !== id) throw conflict();
    validateSession(session, a);
  }
  if (session.status === "complete") {
    await reconcile(l, a, randomUUID(), { session: id });
    throw conflict();
  }
  if (session.status !== "expired" || session.payment_status !== "unpaid" || session.subscription)
    throw conflict();
  const saved = await apply(l, a, id, "expired", randomUUID());
  if (saved.state !== "expired") throw unavailable();
  return closed;
}

async function checkoutLocked(l: Lock, input: BillingInput, current: Attempt | null) {
  const {
    body,
    context: { user },
  } = input;
  const closed = () =>
    new BillingError("Actualice el estado antes de volver a contratar.", 409, "WEB_CHECKOUT_CLOSED");
  const waiting = () =>
    new BillingError(
      "Hay un pago en verificación. Actualice el estado sin volver a pagar.",
      409,
      "WEB_CHECKOUT_REVIEW",
    );
  let a = current;
  if (a && !terminal(a)) {
    if (a.session_id) {
      const result = await reconcile(l, a, randomUUID());
      if (!("url" in result) || !result.url) throw result.can_checkout ? closed() : waiting();
      if (body.resume_checkout !== true)
        throw new BillingError("Reabra el pago pendiente.", 409, "WEB_CHECKOUT_OFFER_OPEN");
      return { url: stripeURL(result.url) };
    }
    // A timed-out creation is retried with the original attempt and original Stripe idempotency key.
    if (a.state !== "opening") throw waiting();
    if (body.resume_checkout !== true) {
      const requested = selectOffer(body.plan, body.interval, body.branches);
      if (a.price_id !== requested.price || a.quantity !== requested.quantity)
        throw new BillingError("Reabra el pago pendiente.", 409, "WEB_CHECKOUT_OFFER_OPEN");
    }
    // An earlier response can be lost after Stripe created the session but
    // before we saved its ID. On reopen, prefer the verified original session.
    const nearExpiry = Date.parse(a.expires_at) - Date.now() < 31 * 60000;
    if (body.resume_checkout === true || nearExpiry) {
      const result = await recoverOpening(l, a);
      if ("url" in result && result.url) return { url: stripeURL(result.url) };
      // Only retry creation with the original idempotency key if the complete
      // search found no session and there is still time to create it.
      if (nearExpiry || !("reason" in result) || result.reason !== "opening")
        throw result.can_checkout ? closed() : waiting();
    }
    await verifyOffer(l, attemptOffer(a), true);
  } else {
    if (body.resume_checkout === true) throw closed();
    if (webBillingProvider() !== "stripe") throw unavailable();
    let offer: Offer;
    try {
      offer = selectOffer(body.plan, body.interval, body.branches);
    } catch {
      throw new BillingError("Seleccione un plan y una frecuencia válidos.");
    }
    if (offer.volume && body.confirmed !== true) throw conflict();
    await verifyOffer(l, offer, true);
    const response = await l.admin.rpc("v2_stripe_begin", {
      p_restaurant: l.rid,
      p_owner: user.id,
      p_lease: l.token,
      p_mode: l.mode,
      p_plan: offer.plan,
      p_cycle: offer.cycle,
      p_price: offer.price,
      p_quantity: offer.quantity,
      p_language: body.language === "en" ? "en" : "es",
    });
    if (response.error || !response.data) throw conflict();
    a = response.data as Attempt;
  }
  if (a.owner_id !== user.id || a.mode !== l.mode || a.restaurant_id !== l.rid || a.state !== "opening")
    throw conflict();
  const session = await l.stripe.checkout.sessions.create(sessionParams(a, user.email), {
    idempotencyKey: "unomesa-checkout-" + a.id,
  });
  validateSession(session, a);
  if (session.status !== "open" || !session.url) throw waiting();
  const url = stripeURL(session.url);
  await apply(l, a, session.id, "open", a.id);
  return { url };
}
async function modify(
  l: Lock,
  a: Attempt,
  action: "resume" | "change" | "branches",
  b: BillingInput["body"],
  lease: Awaited<ReturnType<typeof acquireBilling>>,
) {
  if (b.confirmed !== true || !a.subscription_id || a.state !== "active" || lease.pending_plan_change)
    throw conflict();
  const sub = await l.stripe.subscriptions.retrieve(a.subscription_id, { expand: ["latest_invoice"] });
  const current = inspectSubscription(sub, a);
  if (
    current.state !== "active" ||
    current.offer.price !== a.price_id ||
    current.offer.quantity !== a.quantity ||
    sub.pending_update ||
    sub.schedule
  )
    throw conflict();
  let params: Stripe.SubscriptionUpdateParams;
  if (action === "resume") {
    if (!sub.cancel_at_period_end) throw conflict();
    params = { cancel_at_period_end: false };
  } else {
    if (current.cancelAtEnd) throw conflict();
    if (lease.plan_change_next_at && Date.parse(lease.plan_change_next_at) > Date.now())
      throw new BillingError(
        "Espere hasta la fecha indicada antes de cambiar el plan o la cantidad.",
        429,
        "PLAN_CHANGE_COOLDOWN",
      );
    const old = current.offer;
    if (
      action === "branches"
        ? old.plan !== "advanced" ||
          old.cycle !== "month" ||
          b.expected_capacity !== a.quantity ||
          b.branches === undefined
        : a.quantity !== 1 ||
          b.expected_plan !== old.plan ||
          b.expected_interval !== old.cycle ||
          b.branches !== undefined
    )
      throw conflict();
    let offer: Offer;
    try {
      offer =
        action === "branches" ? selectOffer("advanced", "month", b.branches) : selectOffer(b.plan, b.interval);
    } catch {
      throw conflict();
    }
    if (offer.price === a.price_id && offer.quantity === a.quantity) throw conflict();
    await verifyOffer(l, offer, true);
    params = {
      items: [{ id: sub.items.data[0].id, price: offer.price, quantity: offer.quantity }],
      payment_behavior: "error_if_incomplete",
      proration_behavior: "always_invoice",
    };
  }
  const key = hash(JSON.stringify([a.id, sub.id, objectId(sub.latest_invoice), sub.canceled_at, params]));
  await l.stripe.subscriptions.update(sub.id, params, { idempotencyKey: "unomesa-update-" + key });
  return reconcile(l, a, randomUUID());
}
async function perform(action: Action, req: NextRequest, input: BillingInput) {
  const { admin, user, restaurant, client } = input.context,
    rid = restaurant.id;
  const reply = (value: unknown) => NextResponse.json(value, { headers: { "Cache-Control": "no-store" } });
  if (/UnoMesa-(iOS|Android)\//i.test(req.headers.get("user-agent") || "") && action !== "refresh")
    throw conflict();
  await strictRateLimit(req, "billing:stripe:" + action, action === "refresh" ? 15 : 6, user.id);
  const exempt = await client.rpc("v2_billing_exempt", { p_restaurant: rid });
  if (exempt.error) throw unavailable();
  if (exempt.data === true && action === "refresh") return reply({ verified: false, reason: "exempt" });
  if (exempt.data !== false || ["suspended", "deleted"].includes(restaurant.access_status)) throw conflict();
  const api = service(),
    lease = await acquireBilling(admin, rid);
  const l = { admin, rid, token: lease.lease_token, ...api };
  try {
    const a = await latest(admin, rid);
    if (a && (a.owner_id !== user.id || a.mode !== l.mode)) throw conflict();
    if (action === "checkout") return reply(await checkoutLocked(l, input, a));
    if (!a && action === "refresh") return reply({ verified: false, reason: "no_subscription" });
    if (!a) throw conflict();
    if (action === "cancelCheckout") {
      if (lease.pending_plan_change) throw conflict();
      return reply(await cancelCheckoutLocked(l, input, a));
    }
    if (action === "refresh") {
      if (terminal(a))
        return reply({
          provider: "stripe",
          verified: true,
          provider_status: a.state,
          can_checkout: true,
          ends_at: null,
          refunded: false,
        });
      const status = a.session_id ? await reconcile(l, a, randomUUID()) : await recoverOpening(l, a);
      if ("url" in status)
        return reply({
          provider: "stripe",
          verified: status.reason !== "opening",
          provider_status: status.reason,
          can_checkout: status.can_checkout,
        });
      return reply(status);
    }
    const account = await admin.from("v2_payment_accounts").select("*").eq("restaurant_id", rid).single();
    const p = account.data;
    if (
      account.error ||
      !p ||
      p.owner_id !== user.id ||
      p.mode !== l.mode ||
      p.provider !== "stripe" ||
      !p.external_customer_id
    )
      throw conflict();
    if (action === "portal") {
      const portal = await l.stripe.billingPortal.sessions.create({
        customer: p.external_customer_id,
        return_url: returnURL(input.body.language),
      });
      return reply({ url: stripeURL(portal.url) });
    }
    if (p.external_subscription_id !== a.subscription_id || p.external_customer_id !== a.customer_id)
      throw conflict();
    return reply(await modify(l, a, action, input.body, lease));
  } finally {
    await releaseBilling(admin, rid, l.token);
  }
}
export const cancelCheckout = (r: NextRequest, i: BillingInput) => perform("cancelCheckout", r, i);
export const checkout = (r: NextRequest, i: BillingInput) => perform("checkout", r, i);
export const portal = (r: NextRequest, i: BillingInput) => perform("portal", r, i);
export const refresh = (r: NextRequest, i: BillingInput) => perform("refresh", r, i);
export const change = (r: NextRequest, i: BillingInput) => perform("change", r, i);
export const resume = (r: NextRequest, i: BillingInput) => perform("resume", r, i);
export const changeBranches = (r: NextRequest, i: BillingInput) => perform("branches", r, i);

// Verify the endpoint signature before any database access or Stripe API lookup.
export const eventTypes = new Set([
  "checkout.session.completed",
  "checkout.session.expired",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
]);
export async function webhook(req: NextRequest) {
  const reply = (status: number) =>
    NextResponse.json({ received: status === 200 }, { status, headers: { "Cache-Control": "no-store" } });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return reply(400);
  try {
    const api = service();
    const raw = await readBoundedText(req, 1024 * 1024);
    let event: Stripe.Event;
    try {
      event = api.stripe.webhooks.constructEvent(raw, signature, process.env.STRIPE_WEBHOOK_SECRET!, 300);
    } catch {
      return reply(400);
    }
    if (event.livemode !== (api.mode === "live") || event.account) return reply(400);
    if (!eventTypes.has(event.type)) return reply(200);
    const data = event.data.object;
    let id: string | undefined;
    const expected: { session?: string; subscription?: string } = {};
    if (data.object === "checkout.session") {
      expected.session = data.id;
      id = data.metadata?.unomesa_attempt;
    } else if (data.object === "subscription") {
      expected.subscription = data.id;
      id = data.metadata?.unomesa_attempt;
    } else if (data.object === "invoice") {
      const sid = invoiceSubscription(data);
      if (!sid) return reply(200);
      expected.subscription = sid;
      id = data.parent?.subscription_details?.metadata?.unomesa_attempt;
      if (!id) id = (await api.stripe.subscriptions.retrieve(sid)).metadata.unomesa_attempt;
    }
    if (!id || !/^[a-f0-9-]{36}$/i.test(id)) return reply(200);
    const { admin } = serverClients();
    const ref = await admin.from("v2_stripe_checkouts").select("restaurant_id").eq("id", id).maybeSingle();
    if (ref.error || !ref.data) return reply(503);
    const rid = ref.data.restaurant_id,
      lease = await acquireBilling(admin, rid, true);
    try {
      const a = await latest(admin, rid);
      if (!a || a.id !== id || terminal(a)) return reply(200);
      await reconcile({ ...api, admin, rid, token: lease.lease_token }, a, event.id, expected);
      return reply(200);
    } finally {
      await releaseBilling(admin, rid, lease.lease_token);
    }
  } catch (e) {
    return reply(e instanceof RequestSafetyError ? e.status : 503);
  }
}

// Housekeeping is conservative. Only a terminal, matching subscription can be removed.
export async function canDelete(account: {
  mode: string;
  external_subscription_id: string | null;
  external_customer_id: string | null;
}) {
  const api = service();
  if (account.mode !== api.mode || !account.external_subscription_id || !account.external_customer_id)
    return false;
  const { admin } = serverClients();
  const ref = await admin
    .from("v2_stripe_checkouts")
    .select("restaurant_id")
    .eq("subscription_id", account.external_subscription_id)
    .maybeSingle();
  if (ref.error || !ref.data) return false;
  const a = await latest(admin, ref.data.restaurant_id);
  if (
    !a ||
    a.state !== "cancelled" ||
    a.subscription_id !== account.external_subscription_id ||
    a.customer_id !== account.external_customer_id
  )
    return false;
  const sub = await api.stripe.subscriptions.retrieve(a.subscription_id);
  return (
    sub.status === "canceled" &&
    objectId(sub.customer) === a.customer_id &&
    sub.metadata.unomesa_attempt === a.id &&
    sub.livemode === (api.mode === "live")
  );
}
