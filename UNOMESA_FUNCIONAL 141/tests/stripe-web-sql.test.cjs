const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { randomUUID: uuid, createHash } = require("node:crypto"),
  fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const read = (f) => fs.readFileSync(f, "utf8");
const migration = read("98_STRIPE_WEB.sql");
const original = read("86_GESTION_CON_PROVEEDOR_ORIGINAL.sql");
const branches = read("56_MULTISUCURSAL.sql");
const legacy = read("tests/fixtures/legacy-lemon-rpcs.sql");
const part = (text, start, end) => {
  const p = text.indexOf(start),
    q = text.indexOf(end, p);
  assert(p >= 0 && q > p);
  return text.slice(p, q);
};

test("Stripe SQL 98 on isolated Postgres: retries, permissions, existing providers, atomic plan, renewal and resubscription", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const rid = uuid(),
    owner = uuid(),
    lease = uuid(),
    other = uuid();
  const value = async (sql, args = []) => Object.values((await db.query("select " + sql, args)).rows[0])[0];
  await db.exec(
    "create role anon; create role authenticated; create role service_role; create schema auth;" +
      "create function auth.uid() returns uuid language sql as $$select '" +
      owner +
      "'::uuid$$;" +
      "create table v2_restaurants(id uuid primary key,owner_id uuid,billing_parent_id uuid,access_status text default 'trialing'," +
      "plan_code text default 'advanced', billing_cycle text default 'month', subscription_status text default 'trialing',trial_ends_at timestamptz default now()+interval '7 days'," +
      "billing_current_period_end timestamptz,billing_cancel_at_period_end boolean,lemon_subscription_id text,stripe_subscription_id text," +
      "grace_ends_at timestamptz,export_until timestamptz,restricted_at timestamptz,deletion_scheduled_at timestamptz,billing_enforcement_enabled boolean,exempt boolean default false);" +
      "create table v2_members(restaurant_id uuid,status text); create table v2_plan_limits(plan_code text,max_members int); insert into v2_plan_limits values('advanced',15),('basic',1);" +
      "create table v2_billing_state(restaurant_id uuid primary key,lease_token uuid,lease_until timestamptz,pending_plan_change jsonb,plan_change_next_at timestamptz);" +
      "create table v2_payment_accounts(restaurant_id uuid primary key,owner_id uuid,provider text,mode text,plan_code text,billing_cycle text,external_subscription_id text unique,external_customer_id text,switch_started_at timestamptz,switch_attempt uuid,provider_updated_at timestamptz);" +
      "create table v2_billing_events(event_id text primary key,restaurant_id uuid,event_created bigint);" +
      "create table v2_branches(root_id uuid,status text); create table v2_branch_entitlements(restaurant_id uuid primary key,capacity int,provider text,external_id text,checked_at timestamptz);" +
      "create table v2_store_purchases(restaurant_id uuid,mode text); create table v2_lemon_checkouts(restaurant_id uuid,owner_id uuid); create table v2_apple_checkout_intents(restaurant_id uuid,released_at timestamptz,deadline timestamptz);" +
      "create function v2_apple_intent_deadline(i v2_apple_checkout_intents) returns timestamptz language sql as $$select i.deadline$$;" +
      "create table v2_mobile_handoff_attempts(restaurant_id uuid,armed_at timestamptz,resolved_at timestamptz);" +
      "create function v2_billing_exempt_single(rid uuid) returns boolean language sql as $$select exempt from public.v2_restaurants where id=rid$$;" +
      "create function v2_billing_exempt(rid uuid) returns boolean language sql as $$select public.v2_billing_exempt_single(rid)$$;" +
      part(
        original,
        "create or replace function public.v2_management_provider",
        "revoke all on function public.v2_management_provider",
      ) +
      part(
        original,
        "create or replace function public.v2_original_provider_guard",
        "revoke all on function public.v2_original_provider_guard",
      ) +
      "create trigger v2_original_provider_account before insert or update of provider on v2_payment_accounts for each row execute function v2_original_provider_guard();" +
      "create function v2_billing_source(p_restaurant uuid) returns jsonb language sql as $$select jsonb_build_object('management_provider',public.v2_management_provider(p_restaurant),'has_subscription',a.external_subscription_id is not null) from public.v2_payment_accounts a where a.restaurant_id=p_restaurant$$;" +
      part(
        branches,
        "create or replace function public.v2_branch_apply_capacity",
        "revoke all on function public.v2_billing_root",
      ) +
      part(
        legacy,
        "create or replace function public.v2_apply_payment_event",
        "CREATE OR REPLACE FUNCTION public.v2_lemon_apply",
      ),
  );
  await db.exec(migration);
  await db.exec(migration);
  assert.equal(await value("has_table_privilege('authenticated','v2_stripe_checkouts','select')"), false);
  for (const name of ["v2_stripe_begin", "v2_stripe_apply"]) {
    assert.equal(
      await value("has_function_privilege('authenticated',oid,'execute') from pg_proc where proname=$1", [name]),
      false,
    );
    assert.equal(
      await value("has_function_privilege('service_role',oid,'execute') from pg_proc where proname=$1", [name]),
      true,
    );
  }
  await db.query("insert into v2_restaurants(id,owner_id) values($1,$2)", [rid, owner]);
  await db.query("insert into v2_billing_state values($1,$2,now()+interval '90 seconds')", [rid, lease]);
  const begin = (who = owner, token = lease) =>
    value("public.v2_stripe_begin($1,$2,$3,'live','advanced','month','price_advanced',1,'es')", [rid, who, token]);
  await assert.rejects(begin(other), /STRIPE_OWNER/);
  await assert.rejects(begin(owner, other), /STRIPE_LOCK/);
  await db.exec("update v2_restaurants set exempt=true");
  await assert.rejects(begin(), /STRIPE_OWNER/);
  await db.exec("update v2_restaurants set exempt=false");
  for (const provider of ["apple", "google_play", "lemon_squeezy"]) {
    await db.query(
      "insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode) values($1,$2,$3,'live')",
      [rid, owner, provider],
    );
    await assert.rejects(begin(), /STRIPE_OWNER/);
    assert.equal(await value("provider from v2_payment_accounts"), provider);
    await db.exec("delete from v2_payment_accounts");
  }
  await db.query("insert into v2_apple_checkout_intents values($1,null,now()+interval '4 minutes')", [rid]);
  await assert.rejects(begin(), /STRIPE_OWNER/);
  await db.exec("update v2_apple_checkout_intents set released_at=now()");
  let a = await begin();
  const save = (state, event, patch = {}) => {
    const info = {
      id: a.id,
      token: lease,
      session: "cs_live_new",
      customer: "cus_1",
      sub: "sub_1",
      price: "price_advanced",
      quantity: 1,
      ...patch,
    };
    const receipt = createHash("sha256").update(event).digest("hex");
    return value(
      "public.v2_stripe_apply($1,$2,$3,$4,$5,$6,'advanced','month',$7,$8,now()+interval '30 days',false,now(),$9)",
      [info.id, info.token, info.session, state, info.customer, info.sub, info.price, info.quantity, receipt],
    );
  };
  const source = () => value("v2_billing_source($1)", [rid]);
  assert.equal((await source()).checkout_pending, true);
  await assert.rejects(
    save("expired", "premature", { session: null, customer: null, sub: null }),
    /STRIPE_BINDING/,
  );
  await assert.rejects(
    save("open", "crossenv", { session: "cs_test_bad", customer: null, sub: null }),
    /STRIPE_BINDING/,
  );
  await save("open", "create", {session:"cs_live_first", sub: null, customer: null });
  await assert.rejects(begin());
  const first = a.id;
  await save("expired","close-unpaid",{session:"cs_live_first",sub:null,customer:null});
  assert.equal((await source()).checkout_pending,false);
  assert.equal((await source()).can_checkout,true);
  assert.equal(await value("subscription_status from v2_restaurants"),"trialing");
  assert.equal(await value("provider from v2_payment_accounts"),"stripe");
  a = await begin();
  assert.notEqual(a.id,first);
  assert.equal((await save("expired","late-close",{session:"cs_live_first",id:first,sub:null,customer:null})).ignored,true);
  assert.equal((await source()).checkout_pending,true);
  await save("open","create-again",{sub:null,customer:null});
  await assert.rejects(save("active", "other", { session: "cs_live_other" }), /STRIPE_BINDING/);
  await assert.rejects(save("active", "wrongqty", { quantity: 2 }), /STRIPE_SUBSCRIPTION/);
  await save("processing", "waiting");
  assert.equal((await source()).payment_pending, true);
  assert.equal(await value("subscription_status from v2_restaurants"), "trialing");
  await save("active", "paid");
  assert.equal(await value("subscription_status from v2_restaurants"), "active");
  assert.equal(await value("capacity from v2_branch_entitlements"), 1);
  assert.equal((await source()).checkout_pending, false);
  assert.equal((await save("active", "paid")).ignored, true);
  assert.equal(await value("count(*)::int from v2_billing_events"), 1);
  await assert.rejects(save("active", "othercustomer", { customer: "cus_2" }), /STRIPE_BINDING/);
  await assert.rejects(db.exec("update v2_payment_accounts set provider='apple'"), /STORE_ORIGINAL_PROVIDER/);
  const multiple = { price: "price_multi", quantity: 3 };
  await save("active", "plan", multiple);
  assert.equal(await value("capacity from v2_branch_entitlements"), 3);
  assert.equal(await value("plan_change_next_at>now()+interval '23 hours' from v2_billing_state"), true);
  await db.query("insert into v2_branches values($1,'active')", [rid]);
  await assert.rejects(save("active", "downgrade"), /STRIPE_BRANCHES/);
  await save("past_due", "failed", multiple);
  assert.equal(await value("subscription_status from v2_restaurants"), "past_due");
  await save("active", "renew", multiple);
  await save("cancelled", "cancel", multiple);
  assert.equal((await source()).source_ended, true);
  await db.exec("update v2_branches set status='archived'");
  const next = await begin();
  assert.equal(next.customer_id, "cus_1");
  await save("active", "paidagain", { id: next.id, sub: "sub_2", session: "cs_live_second" });
  assert.equal((await save("cancelled", "late", multiple)).ignored, true);
  assert.equal(await value("external_subscription_id from v2_payment_accounts"), "sub_2");
  assert.equal(await value("subscription_status from v2_restaurants"), "active");
});
