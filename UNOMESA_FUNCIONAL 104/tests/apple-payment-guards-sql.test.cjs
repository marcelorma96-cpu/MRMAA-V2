const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const read = (name) => readFileSync(name, 'utf8');
const migration = read('76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql');

async function one(db, sql, args = []) {
  return (await db.query(sql, args)).rows[0]?.value;
}

test('Apple prepare, provider hold, account transfer, stale handler and retention are enforced in PostgreSQL', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table v2_restaurants(id uuid primary key, owner_id uuid, billing_parent_id uuid,
       billing_enforcement_enabled boolean default true, access_status text default 'trialing',
       plan_code text default 'advanced',billing_cycle text default 'month',subscription_status text default 'trialing',
       billing_current_period_end timestamptz, billing_cancel_at_period_end boolean default false,
       grace_ends_at timestamptz, trial_ends_at timestamptz default now()+interval '10 days',
       lemon_subscription_id text,stripe_subscription_id text);
      create table v2_billing_state(restaurant_id uuid primary key,lease_token uuid);
      create table v2_lemon_checkouts(restaurant_id uuid,expires_at timestamptz);
      create table v2_payment_accounts(restaurant_id uuid primary key,owner_id uuid,provider text,mode text,
       external_subscription_id text,external_customer_id text,plan_code text,billing_cycle text);
      create function v2_billing_exempt_single(uuid) returns boolean language sql as 'select false';
      create function v2_billing_exempt(uuid) returns boolean language sql as 'select false';
      create function v2_account_billing(p_restaurant uuid) returns jsonb language sql as
       'select to_jsonb(r) from public.v2_restaurants r where r.id=p_restaurant';
      create function v2_retention_delete(p_restaurant uuid) returns jsonb language sql as
       'select jsonb_build_object(''deleted'',true)';
    `);
    await db.exec(read('55_SUSCRIPCIONES_APPLE_GOOGLE.sql'));
    const branchSql = read('56_MULTISUCURSAL.sql');
    await db.exec(branchSql.match(/create table if not exists public\.v2_branch_entitlements\([\s\S]*?\n\);/i)[0]);
    await db.exec(branchSql.match(/create or replace function public\.v2_branch_apply_capacity\([\s\S]*?end \$\$;/i)[0]);
    const accessOid = () => one(db, "select 'v2_account_billing(uuid)'::regprocedure::oid as value");
    const originalOid = await accessOid();
    await db.exec(migration);
    await db.exec(migration);
    assert.equal(await accessOid(), originalOid);
    for (const role of ['anon','authenticated']) {
      assert.equal(await one(db, "select has_table_privilege($1,'v2_apple_sandbox_accounts','SELECT') as value",[role]),false);
      assert.equal(await one(db, "select has_function_privilege($1,'v2_apple_open_intent(uuid,uuid,uuid,uuid)','EXECUTE') as value",[role]),false);
    }
    assert.equal(await one(db, "select has_function_privilege('service_role','v2_store_prepare_before_76(uuid,uuid,text,text,uuid)','EXECUTE') as value"),false);

    const restaurant = randomUUID(), owner = randomUUID(), lease = randomUUID();
    const olderAttempt = randomUUID(), newAttempt = randomUUID();
    await db.query('insert into v2_restaurants(id,owner_id) values($1,$2)',[restaurant,owner]);
    await db.query('insert into v2_billing_state values($1,$2)',[restaurant,lease]);
    const open = attempt => one(db, 'select v2_apple_open_intent($1,$2,$3,$4) as value',[restaurant,owner,lease,attempt]);
    const release = attempt => one(db, 'select v2_apple_release_intent($1,$2,$3,$4) as value',[restaurant,owner,lease,attempt]);
    const retain = () => one(db, 'select v2_retention_delete($1) as value',[restaurant]);
    const pin = provider => db.query('insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode) values($1,$2,$3,$4)',
      [restaurant,owner,provider,'live']);
    await db.query("insert into v2_lemon_checkouts values($1, now()+interval '10 minutes')",[restaurant]);
    await assert.rejects(open(olderAttempt), /STORE_PROVIDER_CONFLICT/);
    await db.query("update v2_lemon_checkouts set expires_at=now()-interval '1 minute' where restaurant_id=$1",[restaurant]);
    const token = await open(olderAttempt);
    assert.equal(await open(newAttempt),token);
    assert.equal(await release(olderAttempt),false);
    assert.equal((await retain()).deleted,false);
    await assert.rejects(pin('google_play'), /APPLE_CHECKOUT_PENDING/);
    await assert.rejects(pin('lemon_squeezy'), /APPLE_CHECKOUT_PENDING/);
    assert.equal(await release(newAttempt),true);
    assert.equal((await retain()).deleted,true);
    await open(randomUUID());
    await db.query("update v2_apple_checkout_intents set expires_at=now()-interval '1 second' where restaurant_id=$1",[restaurant]);
    await pin('lemon_squeezy');
    assert.equal((await retain()).deleted,true);
    await assert.rejects(open(randomUUID()),/STORE_PROVIDER_CONFLICT/);
    // Remove the temporary synthetic competing checkout to exercise an ownership change.
    await db.query('delete from v2_payment_accounts where restaurant_id=$1',[restaurant]);
    const transferredOwner=randomUUID();
    await db.query('update v2_restaurants set owner_id=$2 where id=$1',[restaurant,transferredOwner]);
    await assert.rejects(db.query('select v2_apple_prepare($1,$2,$3)',[restaurant,transferredOwner,lease]),/STORE_OWNER_CHANGED/);
    await assert.rejects(db.query(`select v2_apple_apply($1,$2,$3,'live','101','101','com.unomesa.basic.month',
      'basic','month',true,now()+interval '1 month',false,false,false,1)`,[restaurant,lease,token]),/STORE_OWNER_CHANGED/);
    await assert.rejects(db.query(`select v2_store_apply($1,$2,'apple','test','101','101','com.unomesa.basic.month',
      'basic','month',true,now()+interval '1 month',false,false,false)`,[restaurant,lease]),/USE_VERIFIED_APPLE_SANDBOX/);
    assert.equal(await one(db,'select count(*)::int as value from v2_store_purchases'),0);
    assert.equal(await one(db,'select count(*)::int as value from v2_branch_entitlements'),0);
    assert.equal(await one(db,'select subscription_status as value from v2_restaurants where id=$1',[restaurant]),'trialing');
  } finally {
    await db.close();
  }
});
