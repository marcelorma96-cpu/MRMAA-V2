import type Stripe from "stripe";
import { branchCount } from "./branches";
import { isBillingInterval, isPlan, planAmount, type PlanCode, type BillingInterval } from "./plans";

export type Offer = { plan: PlanCode; cycle: BillingInterval; quantity: number; price: string; volume: boolean };
export function catalog() {
  const items: Offer[] = [];
  const add = (plan: PlanCode, cycle: BillingInterval, key: string, volume = false) => {
    const price = process.env["STRIPE_PRICE_" + key];
    if (!price || !/^price_[A-Za-z0-9]+$/.test(price) || items.some((i) => i.price === price))
      throw new Error("STRIPE_CATALOG_CONFIG");
    items.push({ plan, cycle, price, volume, quantity: 1 });
  };
  for (const plan of ["basic", "intermediate", "advanced"] as const) {
    add(plan, "month", plan.toUpperCase() + "_MONTHLY");
    add(plan, "year", plan.toUpperCase() + "_YEARLY");
  }
  add("advanced", "month", "BRANCHES_MONTHLY", true);
  return items;
}
export function selectOffer(plan: unknown, cycle: unknown, branches?: unknown): Offer {
  const quantity = branchCount(branches);
  if (!isPlan(plan) || !isBillingInterval(cycle)) throw new Error("STRIPE_PLAN");
  const selected = catalog().find((i) => i.plan === plan && i.cycle === cycle && i.volume === quantity > 1);
  if (!selected) throw new Error("STRIPE_QUANTITY");
  return { ...selected, quantity };
}
export function checkPrice(p: Stripe.Price, offer: Offer, live: boolean) {
  const r = p.recurring;
  if (
    p.id !== offer.price ||
    !p.active ||
    p.livemode !== live ||
    p.type !== "recurring" ||
    p.currency !== "usd" ||
    p.tax_behavior !== "exclusive" ||
    r?.interval !== offer.cycle ||
    r.interval_count !== 1 ||
    r.usage_type !== "licensed" ||
    r.trial_period_days ||
    p.transform_quantity ||
    p.custom_unit_amount
  )
    throw new Error("STRIPE_PRICE");
  if (offer.volume) {
    const t = p.tiers;
    if (
      p.billing_scheme !== "tiered" ||
      p.tiers_mode !== "volume" ||
      t?.length !== 2 ||
      t[0].up_to !== 1 ||
      t[1].up_to !== null ||
      t[0].unit_amount !== 5500 ||
      t[1].unit_amount !== 4500 ||
      t.some((tier) => (tier.flat_amount ?? 0) !== 0)
    )
      throw new Error("STRIPE_VOLUME");
  } else if (p.billing_scheme !== "per_unit" || p.unit_amount !== planAmount(offer.plan, offer.cycle)) {
    throw new Error("STRIPE_AMOUNT");
  }
}

export const objectId = (o: unknown): string | null =>
  typeof o === "string" ? o : o && typeof o === "object" && "id" in o && typeof o.id === "string" ? o.id : null;

export type Attempt = {
  id: string;
  restaurant_id: string;
  owner_id: string;
  mode: "live" | "test";
  state: string;
  price_id: string;
  quantity: number;
  session_id: string | null;
  customer_id: string | null;
  subscription_id: string | null;
  expires_at: string;
  language: "es" | "en";
  created_at: string;
};
export function attemptOffer(a: Attempt) {
  const item = catalog().find((p) => p.price === a.price_id);
  if (!item || (!item.volume && a.quantity !== 1)) throw new Error("STRIPE_OFFER");
  return { ...item, quantity: branchCount(a.quantity) };
}
export function validateSession(session: Stripe.Checkout.Session, a: Attempt) {
  if (
    session.mode !== "subscription" ||
    !session.managed_payments?.enabled ||
    session.livemode !== (a.mode === "live") ||
    session.client_reference_id !== a.id ||
    session.metadata?.unomesa_attempt !== a.id ||
    (a.session_id && a.session_id !== session.id) ||
    (a.customer_id && objectId(session.customer) !== a.customer_id) ||
    (a.subscription_id && objectId(session.subscription) !== a.subscription_id)
  )
    throw new Error("STRIPE_SESSION");
}
export function invoiceSubscription(invoice: Stripe.Invoice) {
  return (
    objectId(invoice.parent?.subscription_details?.subscription) ||
    objectId((invoice as { subscription?: unknown }).subscription)
  );
}

// Inspect a newly retrieved subscription, never the event's cached status or a success URL.
export function inspectSubscription(sub: Stripe.Subscription, a: Attempt, now = Date.now()) {
  const customer = objectId(sub.customer),
    item = sub.items.data[0];
  if (
    sub.livemode !== (a.mode === "live") ||
    !sub.managed_payments?.enabled ||
    !customer ||
    sub.metadata?.unomesa_attempt !== a.id ||
    (a.customer_id && customer !== a.customer_id) ||
    (a.subscription_id && sub.id !== a.subscription_id) ||
    sub.items.has_more ||
    sub.items.data.length !== 1 ||
    !item ||
    !item.quantity ||
    !item.price?.id
  )
    throw new Error("STRIPE_BINDING");
  const offer = attemptOffer({ ...a, price_id: item.price.id, quantity: item.quantity });
  if (!a.subscription_id && (offer.price !== a.price_id || offer.quantity !== a.quantity))
    throw new Error("STRIPE_INITIAL_PRICE");
  const invoice = sub.latest_invoice,
    end = item.current_period_end;
  const paid = !!(
    invoice &&
    typeof invoice === "object" &&
    invoice.livemode === sub.livemode &&
    invoice.status === "paid" &&
    invoice.amount_remaining === 0 &&
    invoiceSubscription(invoice) === sub.id &&
    objectId(invoice.customer) === customer &&
    invoice.status_transitions?.paid_at &&
    invoice.lines?.data.some(
      (line) =>
        line.pricing?.price_details &&
        objectId(line.pricing.price_details.price) === offer.price &&
        line.quantity === offer.quantity &&
        line.period.end === end,
    )
  );
  const ended = sub.status === "canceled" || sub.status === "incomplete_expired";
  const active = sub.status === "active" && !sub.pause_collection && paid && end * 1000 > now;
  const delinquent = ["past_due", "unpaid", "paused"].includes(sub.status) || !!sub.pause_collection;
  const state = ended ? "cancelled" : active ? "active" : delinquent ? "past_due" : "processing";
  return {
    state,
    offer,
    customer,
    subscription: sub.id,
    paidUntil: active ? new Date(end * 1000).toISOString() : null,
    cancelAtEnd: !!(sub.cancel_at_period_end || sub.cancel_at),
    endedAt: sub.ended_at ? new Date(sub.ended_at * 1000).toISOString() : null,
  };
}
export function stripeURL(value: unknown) {
  const u = new URL(String(value));
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !(
      (u.hostname === "checkout.stripe.com" && u.pathname.startsWith("/c/pay/")) ||
      (u.hostname === "billing.stripe.com" && u.pathname.startsWith("/p/session/"))
    )
  )
    throw new Error("STRIPE_URL");
  return u.href;
}
