const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const migration = readFileSync('77_FIN_PRUEBA_TRAS_COMPRA_MOVIL.sql', 'utf8');
const appleMigration = readFileSync('76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql', 'utf8');
const definitions = require('./fixtures/billing-diagnostic-2026-11-28.json').definitions;
const publicWrite = readFileSync('74_AISLAMIENTO_METADATOS_FACTURACION.sql', 'utf8')
  .match(/create or replace function public\.v2_billing_can_write\(p_restaurant uuid\)[\s\S]*?\$\$;/i)[0];

test('a verified live mobile subscription supersedes write access from its original free trial', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0].result;
  const root = randomUUID(), child = randomUUID(), foreign = randomUUID();
  const write = (id = root) => scalar('select v2_billing_can_write($1) as result', [id]);
  const read = () => scalar('select v2_trial_access_allowed_single($1) as result', [root]);
  const update = (values) => db.query('update v2_restaurants set ' + values + ' where id=$1', [root]);
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table v2_restaurants(id uuid primary key, billing_parent_id uuid, owner_id uuid, exempt boolean default false,
      billing_enforcement_enabled boolean default true, access_status text default 'trialing',
      trial_ends_at timestamptz default now()+interval '10 days', subscription_status text default 'trialing',
      billing_current_period_end timestamptz, grace_ends_at timestamptz, billing_cancel_at_period_end boolean,
      lemon_subscription_id text, stripe_subscription_id text);
    create table v2_payment_accounts(restaurant_id uuid primary key, owner_id uuid, provider text, mode text, external_subscription_id text);
    create function v2_billing_exempt_single(rid uuid) returns boolean language sql as
      'select exempt from public.v2_restaurants where id=rid';
    create function v2_billing_exempt(rid uuid) returns boolean language sql as 'select public.v2_billing_exempt_single(rid)';
    create function v2_mfa_session_allowed() returns boolean language sql as
      $$select current_setting('test.mfa',true) is distinct from 'denied'$$;
    create function v2_billing_root(rid uuid) returns uuid language sql as
      $$select coalesce(billing_parent_id,id) from public.v2_restaurants where id=rid$$;
    create function v2_branch_enabled(uuid) returns boolean language sql as 'select true';
    create function v2_billing_metadata_access(rid uuid) returns boolean language sql as
      $$select public.v2_billing_root(rid)::text=current_setting('test.scope',true)$$;
    create function v2_account_billing(p_restaurant uuid) returns jsonb language sql as 'select null::jsonb';
    create function v2_branch_apply_capacity(uuid,uuid,text,text,integer) returns boolean language sql as 'select true';
  `);
  await db.exec(definitions.v2_billing_can_write_single);
  await db.exec(definitions.v2_trial_access_allowed_single);
  await db.exec(publicWrite);
  await db.exec(readFileSync('55_SUSCRIPCIONES_APPLE_GOOGLE.sql', 'utf8'));
  await db.exec(appleMigration);
  await db.query('insert into v2_restaurants(id,billing_parent_id) values ($1,null),($2,$1),($3,null)', [root, child, foreign]);
  await db.query("select set_config('test.scope',$1,false)", [root]);
  await db.exec("revoke all on function public.v2_billing_can_write(uuid) from public; grant execute on function public.v2_billing_can_write(uuid) to authenticated");
  await update("billing_current_period_end=now()-interval '1 day',subscription_status='cancelled'");
  await db.query("insert into v2_payment_accounts(restaurant_id,provider,mode,external_subscription_id) values($1,'apple','live','123')", [root]);
  await db.query(`insert into v2_store_purchases(restaurant_id,provider,mode,external_id,purchase_reference,product_id,is_ended,verified_until)
    values($1,'apple','live','123','123','com.unomesa.intermediate.month',true,now()-interval '1 day')`, [root]);
  assert.equal(await write(), true); // The previous OR granted write access from the historical trial.
  const snapshot = () => scalar(`select jsonb_build_array(
    (select jsonb_agg(to_jsonb(r) order by id) from v2_restaurants r),
    (select jsonb_agg(to_jsonb(a)) from v2_payment_accounts a),
    (select jsonb_agg(to_jsonb(p)) from v2_store_purchases p)) as result`);
  const oid = () => scalar("select 'v2_billing_can_write_single(uuid)'::regprocedure::oid as result");
  const before = await snapshot(), originalOid = await oid();
  await db.exec(migration);
  await db.exec(migration);
  assert.deepEqual(await snapshot(), before);
  assert.equal(await oid(), originalOid);
  assert.equal(await write(), false);
  assert.equal(await write(child), false);
  assert.equal(await read(), true);
  assert.equal(await write(foreign), false); // The authorized outer function still checks membership.
  for (const role of ['anon','authenticated']) {
    for (const name of ['v2_billing_can_write_single','v2_billing_can_write_single_before_77']) {
      assert.equal(await scalar("select has_function_privilege($1,$2,'EXECUTE') as result", [role,name+'(uuid)']), false);
    }
  }

  await update("subscription_status='active',billing_cancel_at_period_end=true,billing_current_period_end=now()+interval '1 day'");
  assert.equal(await write(child), true); // Cancellation of renewal preserves the paid period.
  await db.exec("set test.mfa='denied'");
  assert.equal(await write(), false);
  await db.exec("set test.mfa='allowed'");
  await update("access_status='suspended'");
  assert.equal(await write(), false);
  await update("access_status='trialing',subscription_status='past_due',grace_ends_at=now()+interval '1 day'");
  assert.equal(await write(), true);
  await update("grace_ends_at=now()-interval '1 day'");
  assert.equal(await write(), false);
  await update("subscription_status='cancelled',exempt=true");
  assert.equal(await write(), true);
  await update("exempt=false,billing_enforcement_enabled=false");
  assert.equal(await write(), true);
  await update('billing_enforcement_enabled=true');
  await db.exec("update v2_payment_accounts set provider='google_play'");
  assert.equal(await write(), true); // A prior Apple receipt cannot prove a Play subscription.
  await db.exec("update v2_store_purchases set provider='google_play'");
  assert.equal(await write(), false);
  await db.query('update v2_store_purchases set restaurant_id=$1', [foreign]);
  assert.equal(await write(), true); // Even a matching receipt ID must belong to this restaurant.
  await db.exec("update v2_payment_accounts set mode='test'");
  await db.query("update v2_store_purchases set restaurant_id=$1,mode='test'", [root]);
  assert.equal(await write(), true);
});
