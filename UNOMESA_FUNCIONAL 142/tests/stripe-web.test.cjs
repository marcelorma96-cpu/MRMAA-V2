const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { randomUUID } = require("node:crypto");
require("tsx/cjs");
const load = require("./helpers/load-ts.cjs"),
  catalog = require("../lib/stripe-catalog.ts");
const { paymentURL } = require("../lib/billing-navigation.ts");
const { subscriptionManagement } = require("../lib/subscription-management.ts");
const { selectBillingProvider } = require("../lib/billing-provider.ts");
const Stripe = require("stripe"),
  end = Math.floor(Date.now() / 1000) + 86400;
const sdk = new Stripe("rk_test_fixture");
for (const name of [
  "BASIC_MONTHLY",
  "BASIC_YEARLY",
  "INTERMEDIATE_MONTHLY",
  "INTERMEDIATE_YEARLY",
  "ADVANCED_MONTHLY",
  "ADVANCED_YEARLY",
  "BRANCHES_MONTHLY",
])
  process.env["STRIPE_PRICE_" + name] = "price_" + name.replace("_", "");
const price = catalog.selectOffer("basic", "month").price;
const base = {
  id: price,
  active: true,
  livemode: false,
  tax_behavior: "exclusive",
  type: "recurring",
  currency: "usd",
  billing_scheme: "per_unit",
  recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
  unit_amount: 2500,
};
const attempt = {
  id: randomUUID(),
  owner_id: randomUUID(),
  restaurant_id: randomUUID(),
  price_id: price,
  quantity: 1,
  mode: "test",
  state: "opening",
  expires_at: new Date(Date.now() + 7200000).toISOString(),
  language: "es",
};
const metadata = { unomesa_attempt: attempt.id },
  sessionId = "cs_test_session",
  url = "https://checkout.stripe.com/c/pay/" + sessionId;
const paid = {
  id: "sub_1",
  object: "subscription",
  status: "active",
  livemode: false,
  customer: "cus_1",
  metadata,
  managed_payments: { enabled: true },
  items: { has_more: false, data: [{ id: "si_1", price: base, quantity: 1, current_period_end: end }] },
  latest_invoice: {
    id: "in_1",
    object: "invoice",
    livemode: false,
    status: "paid",
    amount_remaining: 0,
    customer: "cus_1",
    status_transitions: { paid_at: end - 86400 },
    parent: { subscription_details: { subscription: "sub_1", metadata } },
    lines: { data: [{ quantity: 1, period: { end }, pricing: { price_details: { price } } }] },
  },
};
function setup() {
  const state = { attempt: null, sub: structuredClone(paid), calls: [], events: [], lease: false, adminCalls: 0 };
  const env = {
    ...process.env,
    STRIPE_SECRET_KEY: "rk_test_fixture",
    STRIPE_WEBHOOK_SECRET: "whsec_fake",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    BILLING_PROVIDER: "stripe",
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
    VERCEL_ENV: "",
  };
  const session = {
    id: sessionId,
    object: "checkout.session",
    mode: "subscription",
    metadata,
    status: "open",
    livemode: false,
    managed_payments: { enabled: true },
    client_reference_id: attempt.id,
    url,
  };
  const stripe = {
    webhooks: sdk.webhooks,
    prices: { retrieve: async () => base },
    checkout: {
      sessions: {
        create: async (params, opts) => {
          assert(state.lease);
          state.calls.push({ params, opts });
          return { ...session };
        },
        retrieve: async () => ({ ...session }),
      },
    },
    subscriptions: {
      retrieve: async (id) => {
        assert.equal(id, "sub_1");
        return state.sub;
      },
    },
    billingPortal: {
      sessions: {
        create: async ({ customer }) => {
          assert.equal(customer, "cus_1");
          return { url: "https://billing.stripe.com/p/session/fixture" };
        },
      },
    },
  };
  const admin = {
    from(name) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        in() {
          return { count: 1 };
        },
        single() {
          assert.equal(name, "v2_payment_accounts");
          return {
            data: {
              provider: "stripe",
              mode: "test",
              owner_id: attempt.owner_id,
              external_customer_id: "cus_1",
              external_subscription_id: "sub_1",
            },
          };
        },
        maybeSingle() {
          assert.equal(name, "v2_stripe_checkouts");
          return { data: state.attempt };
        },
      };
    },
    rpc(name, p) {
      assert(state.lease);
      if (name === "v2_stripe_begin") {
        assert(!state.attempt);
        state.attempt = { ...attempt };
        return { data: state.attempt };
      }
      assert.equal(name, "v2_stripe_apply");
      state.events.push(p);
      Object.assign(state.attempt, {
        session_id: p.p_session,
        subscription_id: p.p_subscription,
        customer_id: p.p_customer,
        state: p.p_state,
      });
      return { data: { state: p.p_state } };
    },
  };
  const implementation = load(
    "lib/billing-stripe-provider.ts",
    {
      stripe: {
        default: class {
          constructor() {
            return stripe;
          }
        },
      },
      "./billing-server": {
        BillingError: require("../lib/billing-server.ts").BillingError,
        strictRateLimit: async () => {},
        serverClients: () => {
          state.adminCalls++;
          return { admin };
        },
        acquireBilling: async () => {
          assert(!state.lease);
          state.lease = true;
          return { lease_token: "token" };
        },
        releaseBilling: async () => {
          state.lease = false;
        },
      },
      "./server-scale": require("../lib/server-scale.ts"),
      "./plans": require("../lib/plans.ts"),
      "./branch-server": { assertBranchDowngrade: async () => {} },
      "./stripe-catalog": catalog,
      "./site-origin": { siteOrigin: () => env.NEXT_PUBLIC_SITE_URL },
    },
    { process: { env } },
  );
  const action = async (name, b = {}) =>
    (
      await implementation[name](new Request("http://localhost:3000/"), {
        body: { plan: "basic", interval: "month", ...b },
        context: {
          admin,
          user: { id: attempt.owner_id, email: "owner@example.test" },
          restaurant: { id: attempt.restaurant_id },
          client: { rpc: async () => ({ data: false }) },
        },
      })
    ).json();
  async function notify(type, data, opts = {}) {
    const payload = JSON.stringify({
      id: "evt_fixture",
      type,
      created: Math.floor(Date.now() / 1000),
      livemode: !!opts.live,
      data: { object: data },
    });
    const signature = sdk.webhooks.generateTestHeaderString({
      payload,
      secret: env.STRIPE_WEBHOOK_SECRET,
      timestamp: Math.floor(Date.now() / 1000) - (opts.age || 0),
    });
    return (
      await implementation.webhook(
        new Request("http://localhost:3000/api/billing/stripe", {
          method: "POST",
          headers: { "stripe-signature": signature },
          body: payload + (opts.tamper ? " " : ""),
        }),
      )
    ).status;
  }
  return { action, notify, env, state, session, implementation, stripe };
}
test("existing stores take precedence, Stripe is never a native payment destination", () => {
  assert.equal(selectBillingProvider(null, "lemon_squeezy"), "lemon_squeezy");
  for (const p of ["apple", "google_play", "lemon_squeezy"]) assert.equal(selectBillingProvider(p, "stripe"), p);
  assert.equal(selectBillingProvider(null, "stripe"), "stripe");
  assert.equal(subscriptionManagement("stripe", "apple"), null);
  assert.equal(subscriptionManagement("stripe", "google_play"), null);
  assert.ok(subscriptionManagement("stripe", null).href.includes("www.unomesa.com"));
  for (const u of [url, "https://billing.stripe.com/p/session/ok"])
    assert.equal(paymentURL(u), catalog.stripeURL(u));
  for (const u of [
    "https://checkout.stripe.com.evil.test/c/pay/fake",
    "https://user@checkout.stripe.com/c/pay/id",
    "https://checkout.stripe.com/unexpected",
    "http://billing.stripe.com/p/session/fake",
  ]) {
    assert.throws(() => paymentURL(u));
    assert.throws(() => catalog.stripeURL(u));
  }
});
test("catalog checks currency, period, volume tiers, quantity and live/test separation", () => {
  assert.equal(catalog.catalog().length, 7);
  const o = catalog.selectOffer("advanced", "month", 2);
  const p = {
    ...base,
    id: o.price,
    billing_scheme: "tiered",
    tiers_mode: "volume",
    tiers: [
      { unit_amount: 5500, up_to: 1 },
      { unit_amount: 4500, up_to: null },
    ],
  };
  catalog.checkPrice(p, o, false);
  for (const patch of [
    { tiers_mode: "graduated" },
    { currency: "eur" },
    { livemode: true },
    { active: false },
    { tiers: [] },
    { recurring: { ...base.recurring, interval: "year" } },
  ])
    assert.throws(() => catalog.checkPrice({ ...p, ...patch }, o, false));
  for (const qty of [0, -3, 1.1, 10001, "2"]) assert.throws(() => catalog.selectOffer("advanced", "month", qty));
  assert.throws(() => catalog.selectOffer("advanced", "year", 2));
  const { implementation, env } = setup();
  assert.equal(implementation.stripeMode(), "test");
  env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  assert.throws(() => implementation.stripeMode());
  env.VERCEL_ENV = "preview";
  env.STRIPE_SECRET_KEY = "rk_live_dummy";
  assert.throws(() => implementation.stripeMode());
  env.VERCEL_ENV = "production";
  assert.equal(implementation.stripeMode(), "live");
  delete env.STRIPE_WEBHOOK_SECRET;
  assert.throws(() => implementation.stripeMode());
});
test("payment requires a verified matching paid invoice, price, owner attempt and customer", () => {
  const a = { ...attempt, customer_id: "cus_1", subscription_id: "sub_1" };
  assert.equal(catalog.inspectSubscription(paid, a).state, "active");
  const invoice = paid.latest_invoice;
  for (const patch of [
    { status: "open" },
    { customer: "cus_else" },
    { status_transitions: null },
    { lines: { data: [] } },
    { livemode: true },
    { amount_remaining: 5 },
    { parent: null },
  ])
    assert.equal(
      catalog.inspectSubscription({ ...paid, latest_invoice: { ...invoice, ...patch } }, a).state,
      "processing",
    );
  for (const patch of [
    { status: "past_due" },
    { status: "incomplete" },
    { status: "canceled" },
    { pause_collection: {} },
  ])
    assert.notEqual(catalog.inspectSubscription({ ...paid, ...patch }, a).state, "active");
  for (const patch of [
    { metadata: {} },
    { customer: "cus_else" },
    { id: "sub_2" },
    { managed_payments: null },
    { livemode: true },
  ])
    assert.throws(() => catalog.inspectSubscription({ ...paid, ...patch }, a));
  assert.equal(catalog.inspectSubscription(paid, a, (end + 1) * 1000).state, "processing");
});
test("checkout, retry, signed invoice, portal and late event re-read current subscription without charging twice", async () => {
  const { state, action, notify, session } = setup();
  assert.equal((await action("checkout", { price: "price_overridden", customer: "cus_else" })).url, url);
  assert.equal(state.calls.length, 1);
  const { params, opts } = state.calls[0];
  assert.equal(params.managed_payments.enabled, true);
  assert.equal(params.mode, "subscription");
  assert.equal(params.line_items[0].price, price);
  assert.equal(params.customer, undefined);
  assert.equal(params.subscription_data.metadata.unomesa_attempt, attempt.id);
  assert.ok(opts.idempotencyKey.includes(attempt.id));
  assert.equal(state.events[0].p_state, "open");
  await assert.rejects(action("checkout"), (e) => e.code === "WEB_CHECKOUT_OFFER_OPEN");
  assert.equal((await action("checkout", { resume_checkout: true })).url, url);
  assert.equal(state.calls.length, 1);
  Object.assign(session, { status: "complete", subscription: "sub_1", customer: "cus_1", url: null });
  assert.equal(await notify("invoice.paid", paid.latest_invoice), 200);
  assert.equal(state.events.at(-1).p_state, "active");
  assert.equal((await action("portal")).url, "https://billing.stripe.com/p/session/fixture");
  state.sub.status = "past_due";
  assert.equal(await notify("invoice.payment_failed", paid.latest_invoice), 200);
  assert.equal(state.events.at(-1).p_state, "past_due");
  state.sub.status = "canceled";
  assert.equal(await notify("customer.subscription.updated", paid), 200);
  assert.equal(state.events.at(-1).p_state, "cancelled");
  assert.equal(state.lease, false);
});
test("invalid, expired and cross-environment signatures never reach the database", async () => {
  const { state, notify } = setup();
  for (const opts of [{ tamper: true }, { age: 600 }, { live: true }])
    assert.equal(await notify("invoice.paid", paid.latest_invoice, opts), 400);
  assert.equal(await notify("customer.created", { object: "customer" }), 200);
  assert.equal(state.adminCalls, 0);
});
test("lost response and delayed expiration recover by reference, never blind recreation", async () => {
  const { stripe, state, action, session } = setup();
  state.attempt = { ...attempt };
  stripe.checkout.sessions.list = async function* () {
    yield { ...session, client_reference_id: randomUUID() };
    yield session;
  };
  await action("refresh");
  assert.equal(state.attempt.session_id, session.id);
  assert.equal(state.calls.length, 0);
  state.attempt = { ...attempt, expires_at: new Date(Date.now() - 600000).toISOString() };
  stripe.checkout.sessions.list = async function* () {
    throw new Error("network");
  };
  await assert.rejects(action("refresh"));
  assert.equal(state.attempt.state, "opening");
  stripe.checkout.sessions.list = async function* () {};
  assert.equal((await action("refresh")).can_checkout, true);
  assert.equal(state.attempt.state, "expired");
});
test("a plan change edits only the bound item, and only a new matching paid invoice updates the plan", async () => {
  const { stripe, state, action } = setup();
  state.attempt = {
    ...attempt,
    session_id: sessionId,
    state: "active",
    customer_id: "cus_1",
    subscription_id: "sub_1",
  };
  const intent = {
    confirmed: true,
    expected_plan: "basic",
    expected_interval: "month",
    plan: "advanced",
    interval: "month",
  };
  const advanced = catalog.selectOffer("advanced", "month").price;
  stripe.prices.retrieve = async (id) => (id === advanced ? { ...base, id, unit_amount: 5500 } : base);
  let count = 0;
  stripe.subscriptions.update = async (id, params, opts) => {
    count++;
    assert.equal(id, "sub_1");
    assert.equal(params.payment_behavior, "error_if_incomplete");
    assert.equal(params.items[0].id, "si_1");
    assert.equal(params.items[0].price, advanced);
    assert.equal(params.items.length, 1);
    assert.equal(params.proration_behavior, "always_invoice");
    assert.ok(opts.idempotencyKey.startsWith("unomesa-update-"));
    state.sub.items.data[0].price = { ...base, id: advanced, unit_amount: 5500 };
  };
  await assert.rejects(action("change", { ...intent, confirmed: false }));
  await assert.rejects(action("change", { ...intent, expected_plan: "advanced" }));
  assert.equal(count, 0);
  assert.equal((await action("change", intent)).status, "processing");
  assert.equal(count, 1);
  state.sub.latest_invoice.lines.data[0].pricing.price_details.price = advanced;
  assert.equal((await action("refresh")).status, "active");
  assert.equal(state.events.at(-1).p_plan, "advanced");
});

test("114: production selects Stripe for an unbound web account and preserves the explicit rollback", () => {
  const { implementation, env } = setup();
  delete env.BILLING_PROVIDER;
  for (const stage of ["", "development", "preview"]) {
    env.VERCEL_ENV = stage;
    assert.equal(implementation.webBillingProvider(), "lemon_squeezy");
  }
  env.VERCEL_ENV = "production";
  assert.equal(implementation.webBillingProvider(), "stripe");
  assert.throws(() => implementation.stripeMode()); // local test credential never works in production
  env.BILLING_PROVIDER = "lemon_squeezy";
  assert.equal(implementation.webBillingProvider(), "lemon_squeezy");
  for (const p of ["stripe", "apple", "google_play", "lemon_squeezy"]) {
    assert.equal(selectBillingProvider(p, implementation.webBillingProvider()), p);
  }
  assert.throws(() => selectBillingProvider(null, "unexpected"));
});

test("114: router looks up original ownership before web checkout", async () => {
  const { implementation, env } = setup();
  delete env.BILLING_PROVIDER;
  env.VERCEL_ENV = "production";
  let account = null, original = null, lookupError = null;
  const calls = [];
  const admin = {
    from(table) {
      assert.equal(table, "v2_payment_accounts");
      return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({data:account}) };
    },
    async rpc(name) {
      assert.equal(name, "v2_management_provider");
      return {data:original, error:lookupError};
    },
  };
  const use = name => async () => { calls.push(name); return Response.json({provider:name}); };
  const router = load("lib/billing-provider.ts", {
    "./billing-server": {
      BillingError: require("../lib/billing-server.ts").BillingError,
      requestBody: async () => ({restaurant_id:attempt.restaurant_id}),
      billingContext: async () => ({admin, restaurant:{id:attempt.restaurant_id}}),
    },
    "./billing-stripe-provider": {webBillingProvider:implementation.webBillingProvider, checkout:use("stripe"), portal:use("portal"),cancelCheckout:use("cancelCheckout")},
    "./billing-lemon-provider": {checkout:use("lemon_squeezy")},
    "./lemon-squeezy": {}, "./store-billing-server": {storeAdapter:{}},
  });
  const dispatch = (ua, action="checkout") => router.dispatchBilling(action,
    new Request("https://www.unomesa.com/api/billing/"+action, {headers:{"user-agent":ua}}));
  for (original of ["apple", "google_play"]) assert.equal((await dispatch("Browser")).status,409);
  original = null;
  lookupError = {code:"PGRST202"};
  assert.equal((await dispatch("Browser")).status,503);
  assert.deepEqual(calls, []);
  lookupError = null;
  assert.equal((await dispatch("Browser")).status,200);
  original = "lemon_squeezy";
  assert.equal((await dispatch("Browser")).status,200);
  original = null;
  env.BILLING_PROVIDER = "lemon_squeezy";
  assert.equal((await dispatch("Browser")).status,200);
  account = {provider:"stripe"};
  assert.equal((await dispatch("Browser")).status,200);
  assert.deepEqual(calls, ["stripe","lemon_squeezy","lemon_squeezy","stripe"]);
  assert.equal((await dispatch("Browser","cancelCheckout")).status,200);
  for (const provider of ["apple","google_play","lemon_squeezy",null]) {
    account=provider?{provider}:null;
    assert.equal((await dispatch("Browser","cancelCheckout")).status,409);
  }
  assert.equal(calls.filter(n=>n==="cancelCheckout").length,1);
});

test("114: Stripe adapter declines checkout and portal from both native apps before any API call", async () => {
  const { implementation, state } = setup();
  for (const ua of ["UnoMesa-iOS/1.0", "UnoMesa-Android/1.0.6"]) {
    for (const action of ["checkout", "portal", "cancelCheckout"]) {
      const req = new Request("https://www.unomesa.com/api/billing/"+action, {headers:{"user-agent":ua}});
      await assert.rejects(implementation[action](req, {
        body:{}, context:{restaurant:{id:attempt.restaurant_id},user:{id:attempt.owner_id}}
      }), e => e.code === "STRIPE_STATE" && e.status === 409);
    }
  }
  assert.deepEqual(state.calls, []);
  assert.equal(state.adminCalls, 0);
});

test("115: Stripe Checkout accepts both payment paths and preserves the complete redirect", () => {
  for (const path of ["g", "c"]) for (const mode of ["live", "test"]) {
    const destination = "https://checkout.stripe.com/" + path + "/pay/cs_" + mode + "_fixture?prefill=1#part%2Ftwo%3D";
    assert.equal(catalog.stripeURL(destination), destination);
    assert.equal(paymentURL(destination), destination);
  }
  for (const bad of [
    "https://checkout.stripe.com/g/pay/",
    "https://checkout.stripe.com/g/pay/cs_live_example/unexpected",
    "https://checkout.stripe.com/g/pay/cs_live_example%2Fmore",
    "https://checkout.stripe.com/x/pay/cs_live_example",
    "https://checkout.stripe.com:8443/g/pay/cs_live_example",
    "https://checkout.stripe.com.other.test/g/pay/cs_live_example",
    "https://user:pw@checkout.stripe.com/g/pay/cs_live_example",
    "http://checkout.stripe.com/g/pay/cs_live_example",
    "https://billing.stripe.com/g/pay/cs_live_example",
  ]) {
    assert.throws(() => catalog.stripeURL(bad));
    assert.throws(() => paymentURL(bad));
  }
});

test("115: open and resume a managed /g/pay/ link with no additional session", async () => {
  const { state, action, session } = setup();
  const managed = "https://checkout.stripe.com/g/pay/" + session.id + "#fragment%2Bfixture";
  session.url = managed;
  assert.equal(paymentURL((await action("checkout")).url), managed);
  assert.equal(state.attempt.state, "open");
  assert.equal(state.attempt.session_id, session.id);
  assert.equal(paymentURL((await action("checkout", { resume_checkout: true })).url), managed);
  assert.equal(state.calls.length, 1);
});

test("115: reopen a 114 opening with a matching session before retrying creation", async () => {
  const { stripe, state, action, session } = setup();
  session.url = "https://checkout.stripe.com/g/pay/" + session.id + "#original";
  state.attempt = { ...attempt, created_at: new Date().toISOString() };
  stripe.checkout.sessions.list = async function* () {
    yield { ...session, client_reference_id: randomUUID() };
    yield session;
  };
  const result = await action("checkout", { resume_checkout: true });
  assert.equal(result.url, session.url);
  assert.equal(state.attempt.state, "open");
  assert.equal(state.attempt.session_id, session.id);
  assert.equal(state.calls.length, 0);
});

test("115: never reopen an expired or mismatched session or create after a failed search", async () => {
  const { stripe, state, action, session } = setup();
  state.attempt = { ...attempt, created_at: new Date().toISOString() };
  const reopen = () => action("checkout", { resume_checkout: true });
  stripe.checkout.sessions.list = async function* () { throw new Error("timeout"); };
  await assert.rejects(reopen(), /timeout/);
  stripe.checkout.sessions.list = async function* () { yield { ...session, metadata: {} }; };
  await assert.rejects(reopen(), /STRIPE_SESSION/);
  Object.assign(session, { status: "expired", url: null });
  stripe.checkout.sessions.list = async function* () { yield session; };
  await assert.rejects(reopen(), (e) => e.code === "WEB_CHECKOUT_CLOSED");
  assert.equal(state.attempt.state, "expired");
  assert.equal(state.calls.length, 0);
});

test("115: an opening with no matching session retries the same idempotency key", async () => {
  const { stripe, state, action, session } = setup();
  state.attempt = { ...attempt, created_at: new Date().toISOString() };
  stripe.checkout.sessions.list = async function* () {};
  session.url = "https://checkout.stripe.com/g/pay/" + session.id;
  assert.equal((await action("checkout", { resume_checkout: true })).url, session.url);
  assert.equal(state.calls.length, 1);
  assert.equal(state.calls[0].opts.idempotencyKey, "unomesa-checkout-" + attempt.id);
});

function cancellationFixture() {
  const f = setup();
  f.state.attempt = { ...attempt, session_id: sessionId, state: "open" };
  f.session.payment_status = "unpaid";
  f.expired = [];
  f.stripe.checkout.sessions.expire = async (id, params, opts) => {
    assert(f.state.lease);
    assert.equal(id, sessionId);
    assert.equal(opts.idempotencyKey, "unomesa-expire-" + attempt.id);
    f.expired.push(id);
    return Object.assign(f.session, { status: "expired", url: null });
  };
  f.cancel = (args = {confirmed: true, attempt_id: attempt.id}) => f.action("cancelCheckout", args);
  return f;
}
test("116: preview has no side effects, confirmation closes only that unpaid checkout, retry is safe", async () => {
  const f = cancellationFixture();
  assert.deepEqual(await f.cancel({confirmed:false}), {provider:"stripe", attempt_id:attempt.id, plan:"basic",cycle:"month",quantity:1});
  assert.equal(f.expired.length, 0);
  assert.equal(f.state.events.length, 0);
  const result = await f.cancel();
  assert.deepEqual(result,{provider:"stripe",closed:true,can_checkout:true});
  assert.equal(f.state.attempt.state, "expired");
  assert.deepEqual(await f.cancel(),result);
  assert.equal(f.expired.length,1);
  assert.equal(f.state.calls.length,0);
  assert(!f.state.lease);
});
test("116: stale tabs, incomplete requests, foreign, paid and processing attempts cannot be cancelled", async () => {
  const f = cancellationFixture();
  for (const body of [{}, {confirmed:true}, {confirmed:true,attempt_id:randomUUID()}, {confirmed:false,attempt_id:attempt.id}])
    await assert.rejects(f.cancel(body));
  for (const data of [{state:"processing"},{state:"active"},{state:"cancelled"},{state:"past_due"},{subscription_id:"sub_1"},{owner_id:randomUUID()},{restaurant_id:randomUUID()},{mode:"live"}]) {
    f.state.attempt = {...attempt,session_id:sessionId,state:"open",...data};
    await assert.rejects(f.cancel());
  }
  for (const data of [{payment_status:"paid"},{payment_status:"no_payment_required"},{subscription:"sub_1"},{id:"cs_test_another"},{metadata:{}},{client_reference_id:"wrong"},{livemode:true}]) {
    const g = cancellationFixture();
    Object.assign(g.session,data);
    await assert.rejects(g.cancel());
    assert.equal(g.expired.length,0);
  }
  assert.equal(f.expired.length,0);
  assert.equal(f.state.events.length,0);
});
test("116: payment wins the race with expiration and is reconciled, never released", async () => {
  const f = cancellationFixture();
  f.stripe.checkout.sessions.expire = async () => {
    Object.assign(f.session, {status:"complete", payment_status:"paid", customer:"cus_1", subscription:"sub_1"});
    throw Error("checkout no longer open");
  };
  await assert.rejects(f.cancel());
  assert.equal(f.state.attempt.state,"active");
  assert.equal(f.state.attempt.subscription_id,"sub_1");
  assert(!f.state.events.some(x=>x.p_state==="expired"));
});
test("116: status is verified after a lost Stripe response, unknown result keeps the hold", async () => {
  const f = cancellationFixture();
  f.stripe.checkout.sessions.expire = async () => {throw Error("timeout")};
  await assert.rejects(f.cancel());
  assert.equal(f.state.attempt.state,"open");
  assert.equal(f.state.events.length,0);
  f.stripe.checkout.sessions.expire = async () => {f.session.status="expired";throw Error("timeout")};
  assert.equal((await f.cancel()).closed,true);
  assert.equal(f.state.attempt.state,"expired");
});
test("116: recover a lost ID without opening a new Stripe session", async () => {
  const f = cancellationFixture();
  f.state.attempt={...attempt,session_id:null,created_at:new Date().toISOString()};
  f.stripe.checkout.sessions.list=async function*(){yield f.session;};
  assert.equal((await f.cancel({confirmed:false})).attempt_id,attempt.id);
  assert.equal(f.state.attempt.session_id,sessionId);
  assert.equal((await f.cancel()).closed,true);
  assert.equal(f.state.calls.length,0);
});
