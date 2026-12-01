const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const {PGlite} = require('@electric-sql/pglite');
const apple = require('@apple/app-store-server-library');
const {NextRequest} = require('next/server');

const sandboxRef = 's'.repeat(20);
const productionRef = 'p'.repeat(20);
const sandboxHost = 'sandbox.unomesa.com';

function configuration() {
  return {
    APPLE_SANDBOX_DEPLOYMENT:'true', APPLE_SANDBOX_PROJECT_REF:sandboxRef,
    APPLE_PRODUCTION_PROJECT_REF:productionRef, NEXT_PUBLIC_SUPABASE_URL:'https://' + sandboxRef + '.supabase.co',
    NEXT_PUBLIC_SITE_URL:'https://' + sandboxHost, NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon', SUPABASE_SERVICE_ROLE_KEY:'test-only',
    APPLE_BILLING_MODE:'test', APPLE_BILLING_ENABLED:'true', APPLE_PRIVATE_KEY:'test-only', APPLE_KEY_ID:'fixture',
    APPLE_ISSUER_ID:'fixture', GOOGLE_PLAY_BILLING_ENABLED:'false',
  };
}

async function install(db, isolated=true) {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean DEFAULT false,
      invited_at timestamptz,raw_app_meta_data jsonb DEFAULT '{}');
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,created_at timestamptz DEFAULT now(),not_after timestamptz);
    CREATE TABLE auth.identities(user_id uuid,provider text);
    CREATE TABLE v2_device_sessions(session_id uuid,revoked_at timestamptz,idle_expires_at timestamptz,last_seen_at timestamptz);
    CREATE TABLE v2_legal_acceptances(user_id uuid,restaurant_id uuid,legal_version text,user_agent text,UNIQUE(user_id,legal_version));
    CREATE TABLE v2_restaurants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL, billing_parent_id uuid,
      name text,phone text,country text,language text,currency text,trial_started_at timestamptz,
      billing_enforcement_enabled boolean,billing_exempt_user_id uuid,settings jsonb,
      access_status text DEFAULT 'trialing', plan_code text DEFAULT 'advanced', billing_cycle text DEFAULT 'month',
      subscription_status text DEFAULT 'trialing', billing_current_period_end timestamptz,
      billing_cancel_at_period_end boolean, grace_ends_at timestamptz, trial_ends_at timestamptz DEFAULT now()+interval '10 days',
      lemon_subscription_id text, stripe_subscription_id text);
    CREATE TABLE v2_members(restaurant_id uuid,user_id uuid,role text,status text,name text,email text);
    CREATE TABLE v2_payment_accounts(restaurant_id uuid PRIMARY KEY REFERENCES v2_restaurants,
      owner_id uuid NOT NULL, provider text NOT NULL, mode text NOT NULL CHECK(mode IN ('test','live')),
      external_subscription_id text,external_customer_id text,plan_code text,billing_cycle text,UNIQUE(provider,mode,external_subscription_id));
    CREATE TABLE v2_billing_state(restaurant_id uuid PRIMARY KEY,lease_token uuid,lease_until timestamptz);
    CREATE TABLE v2_branches(restaurant_id uuid,root_id uuid,status text);
    CREATE FUNCTION v2_mfa_session_allowed() RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE FUNCTION v2_take_rate_limit(p_bucket text,p_subject_hash text,p_limit int,p_window_seconds int)
      RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE FUNCTION v2_billing_exempt(p_restaurant uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
    CREATE FUNCTION v2_account_billing(uuid) RETURNS jsonb LANGUAGE sql AS 'SELECT to_jsonb(r) FROM v2_restaurants r WHERE id=$1';
    CREATE FUNCTION v2_billing_acquire(p_restaurant uuid) RETURNS jsonb LANGUAGE sql AS $$
      INSERT INTO v2_billing_state VALUES(p_restaurant, gen_random_uuid(), now() + interval '1 minute')
      ON CONFLICT(restaurant_id) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until
      WHERE v2_billing_state.lease_token IS NULL RETURNING jsonb_build_object('lease_token',lease_token) $$;
  `);
  const bootstrap = require('./fixtures/billing-bootstrap-functions.json');
  for (const name of ['v2_session_is_active','v2_google_registration_state','v2_google_start_trial']) await db.exec(bootstrap[name]);
  await db.exec(fs.readFileSync('64_INGRESO_APPLE.sql','utf8'));
  await db.exec(fs.readFileSync('55_SUSCRIPCIONES_APPLE_GOOGLE.sql','utf8'));
  const branches = fs.readFileSync('56_MULTISUCURSAL.sql','utf8');
  await db.exec(branches.match(/create table if not exists public\.v2_branch_entitlements\([\s\S]*?\n\);/i)[0]);
  await db.exec(branches.match(/create or replace function public\.v2_branch_apply_capacity\([\s\S]*?end \$\$;/i)[0]);
  const marker = fs.readFileSync('76_ENTORNO_SANDBOX_APPLE.sql','utf8')
    .replaceAll('REEMPLAZAR_REF_SANDBOX',sandboxRef).replaceAll('REEMPLAZAR_REF_PRODUCCION',productionRef);
  if(isolated) await db.exec(marker);
}

async function addOwner(db) {
  const user=randomUUID(), session=randomUUID();
  // Supabase Auth has already authenticated this Apple login. Every application
  // restaurant and membership below is provisioned by the actual SQL 64 RPC.
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),$3)",
    [user,user+'@example.test',{provider:'apple'}]);
  await db.query("insert into auth.identities values($1,'apple')",[user]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,user]);
  const profile={accepted:true,legal_version:'2026-09-10',full_name:'Review owner',country:'US',language:'en',currency:'USD'};
  const start = async()=> (await db.query('select v2_apple_start_trial($1,$2,$3) as result',[user,session,profile])).rows[0].result;
  const {created,restaurant_id:restaurant}=await start();
  assert.equal(created,true);
  assert.deepEqual(await start(),{created:false,restaurant_id:restaurant});
  return {user,restaurant};
}

function identifier(name) {
  assert.match(name,/^[a-z_][a-z_0-9]*$/);
  return '"' + name + '"';
}

// Adapter for the PostgREST transport. The handlers' row selections and RPCs execute in PostgreSQL.
function databaseClient(db) {
  return {
    auth:{async getUser(token) {
      const {rows} = await db.query('select id,now() as email_confirmed_at from auth.users where id=$1',[token]);
      return {data:{user:rows[0]}};
    }},
    async rpc(name,args={}) {
      const keys = Object.keys(args);
      const params = keys.map((k,i)=>identifier(k)+' => $'+(i+1)).join(',');
      const {rows} = await db.query('select '+identifier(name)+'('+params+') as data',Object.values(args));
      return rows[0];
    },
    from(table) {
      let cols = '*', values = [], where = [], changes, count;
      const filter = (key,op,val)=>{
        values.push(val); where.push(identifier(key) + op + '$' + values.length); return query;
      };
      const query = {
        select(fields,options={}) {
          cols = fields === '*' ? '*' : fields.split(',').map(identifier).join(',');
          count = options.count; return query;
        },
        update(fields){changes=fields;return query;},
        eq:(key,val)=>filter(key,'=',val),neq:(key,val)=>filter(key,'<>',val),
        in:(key,val)=>{values.push(val);where.push(identifier(key)+'=any($'+values.length+'::text[])');return query;},
        async run() {
          const condition = where.length ? ' where '+where.join(' and ') : '';
          if(changes) {
            const set = Object.keys(changes).map((k,i)=>identifier(k)+'=$'+(values.length+i+1)).join(',');
            await db.query('update '+identifier(table)+' set '+set+condition,[...values,...Object.values(changes)]);
            return {data:null};
          }
          const {rows}=await db.query('select '+cols+' from '+identifier(table)+condition,values);
          return {data:rows,...(count ? {count:rows.length} : {})};
        },
        async maybeSingle(){const {data}=await query.run();assert.ok(data.length<=1);return {data:data[0]??null};},
        async single(){const result=await query.maybeSingle();assert.ok(result.data);return result;},
        then(resolve,reject){return query.run().then(resolve,reject);}
      };
      return query;
    },
  };
}

function fixture(db,env) {
  const receipts = new Map();
  function receipt(reference) { const row = receipts.get(reference); assert.ok(row,'known store transaction');return row; }
  class StoreAPI {
    constructor(_key,_kid,_issuer,bundle,environment) {
      this.environment=environment; assert.equal(bundle,'com.unomesa.app');
    }
    async getTransactionInfo(id) {
      if(this.environment!==apple.Environment.SANDBOX) throw new Error('Transaction not present in production');
      receipt(id);return {signedTransactionInfo:id};
    }
    async getAllSubscriptionStatuses(id){
      return {data:[{lastTransactions:[{originalTransactionId:id,signedTransactionInfo:id,signedRenewalInfo:id,status:receipt(id).status}]}]};
    }
  }
  class Verifier {
    constructor(_roots,online,environment){assert.equal(online,true);this.environment=environment;}
    async verifyAndDecodeTransaction(id) {
      assert.equal(this.environment,apple.Environment.SANDBOX);
      const row=receipt(id);
      return {originalTransactionId:id,appAccountToken:row.token,productId:row.product,expiresDate:row.until,
        inAppOwnershipType:'PURCHASED',type:'Auto-Renewable Subscription'};
    }
    async verifyAndDecodeRenewalInfo(id){
      const row=receipt(id);
      return {originalTransactionId:id,autoRenewStatus:row.renew,autoRenewProductId:row.next||row.product};
    }
    async verifyAndDecodeNotification(id){return {notificationType:'DID_CHANGE_RENEWAL_STATUS',data:{signedTransactionInfo:id}};}
  }
  const client=databaseClient(db), modules = new Map();
  const stubs={
    '@supabase/supabase-js':{createClient:()=>client},
    '@apple/app-store-server-library':{...apple,AppStoreServerAPIClient:StoreAPI,SignedDataVerifier:Verifier}
  };
  function load(file) {
    if(modules.has(file))return modules.get(file);
    const exports={}; modules.set(file,exports);
    const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const resolve=id=>stubs[id] || (id.startsWith('.') ? load(path.resolve(path.dirname(file),id+'.ts')) :
      id.startsWith('@/') ? load(path.resolve(id.slice(2)+'.ts')) : require(id));
    vm.runInNewContext(code,{exports,require:resolve,process:{env,cwd:process.cwd},Buffer,Date,URL,Error,Request,Response,Headers,
      TextDecoder,TextEncoder,console},{filename:file});
    return exports;
  }
  const {POST}=load(path.resolve('app/api/billing/store/route.ts'));
  const {storeWebhook}=load(path.resolve('lib/store-billing-server.ts'));
  const {POST:refreshRoute}=load(path.resolve('app/api/billing/refresh/route.ts'));
  function request(endpoint,payload,user,host=sandboxHost) {
    return new NextRequest('https://'+host+endpoint,{method:'POST',headers:{'content-type':'application/json',
      origin:'https://'+host,host,...(user?{authorization:'Bearer '+user}:{})},body:JSON.stringify(payload)});
  }
  async function checkout(owner,action,details={},host) {
    const response=await POST(request('/api/billing/store',{provider:'apple',plan:'basic',cycle:'month',branches:1,
      restaurant_id:owner.restaurant,action,...details},owner.user,host));
    return {status:response.status,body:await response.json()};
  }
  async function refresh(owner) {
    const response=await refreshRoute(request('/api/billing/refresh',{restaurant_id:owner.restaurant},owner.user));
    const state=await response.json();
    assert.equal(response.status,200,JSON.stringify(state));return state;
  }
  return {checkout,refresh,receipts,async notify(id){
    const response=await storeWebhook(request('/api/billing/apple/notifications',{signedPayload:id}),'apple');
    assert.equal(response.status,200);return response.json();
  }};
}

test('two fresh, unlisted Apple accounts can independently purchase, restore and manage subscriptions in the isolated database',async()=>{
  const db = new PGlite();
  try {
    await install(db);
    const first=await addOwner(db), second=await addOwner(db);
    const setup=configuration(), {checkout,refresh,receipts,notify}=fixture(db,setup);
    const active=Date.now()+86400000, basic='com.unomesa.basic.month', advanced='com.unomesa.advanced.month';
    const read=async(r)=>(await db.query('select * from v2_restaurants where id=$1',[r.restaurant])).rows[0];
    const period=(await read(first)).trial_ends_at.getTime();
    assert.equal((await refresh(first)).reason,'no_subscription');
    assert.equal((await checkout({...first,user:second.user},'prepare')).status,403);
    const tokens=[];
    for(const [i,restaurant] of [first,second].entries()){
      const prepared=await checkout(restaurant,'prepare');
      assert.equal(prepared.status,200,JSON.stringify(prepared.body));assert.equal(prepared.body.productId,basic);
      const token=prepared.body.accountToken;tokens.push(token);
      assert.equal((await read(restaurant)).subscription_status,'trialing');
      const reference=String(100+i);
      receipts.set(reference,{token,product:basic,until:active,renew:1,status:apple.Status.ACTIVE});
      const verified=await checkout(restaurant,'verify',{reference});
      assert.equal(verified.status,200,JSON.stringify(verified.body));assert.equal(verified.body.verified,true);
      assert.equal((await read(restaurant)).plan_code,'basic');
    }
    assert.notEqual(tokens[0],tokens[1]);
    assert.equal((await checkout(second,'verify',{reference:'100'})).status,409);
    const row=receipts.get('100');
    const change=await checkout(first,'prepare',{plan:'advanced'});
    assert.equal(change.body.replacement,'100');assert.equal(change.body.productId,advanced);
    row.product=advanced;
    assert.equal((await checkout(first,'verify',{reference:'100'})).body.plan,'advanced');
    row.next=basic;
    assert.equal((await notify('100')).scheduledProductId,basic);
    assert.equal((await read(first)).plan_code,'advanced');
    row.product=basic;row.renew=0;
    assert.equal((await notify('100')).status,'active');
    const cancelled=await read(first);
    assert.equal(cancelled.plan_code,'basic');assert.equal(cancelled.billing_cancel_at_period_end,true);
    // StoreKit restore supplies the original transaction through this same authenticated verify entrypoint.
    const restored=await checkout(first,'verify',{reference:'100'});
    assert.equal(restored.body.verified,true);assert.equal(restored.body.status,'active');
    assert.equal((await refresh(first)).status,'active');
    row.status=apple.Status.EXPIRED; row.until=Date.now()-10000;
    assert.equal((await notify('100')).status,'cancelled');
    assert.equal((await read(first)).trial_ends_at.getTime(),period);
    assert.equal((await read(second)).subscription_status,'active');
    assert.equal((await db.query('select count(*)::int as n from v2_store_purchases')).rows[0].n,2);
  } finally {await db.close();}
});

test('a marker alone cannot enable unlisted checkout on the production host, mismatched project, or Google Play',async()=>{
  const db=new PGlite();
  try{
    await install(db);const owner=await addOwner(db);
    for(const [config,host,provider] of [
      [{},'www.unomesa.com','apple'],
      [{NEXT_PUBLIC_SUPABASE_URL:'https://'+productionRef+'.supabase.co'},sandboxHost,'apple'],
      [{APPLE_SANDBOX_DEPLOYMENT:'',NEXT_PUBLIC_SITE_URL:'https://www.unomesa.com',STORE_TEST_RESTAURANT_IDS:randomUUID()},'www.unomesa.com','apple'],
      [{GOOGLE_PLAY_BILLING_ENABLED:'true',GOOGLE_PLAY_BILLING_MODE:'test',STORE_TEST_RESTAURANT_IDS:randomUUID()},sandboxHost,'google_play'],
    ]){
      const {checkout}=fixture(db,{...configuration(),...config});
      assert.ok((await checkout(owner,'prepare',{provider},host)).status>=400,provider+' '+host);
    }
    assert.equal((await db.query('select count(*)::int as n from v2_payment_accounts')).rows[0].n,0);
    assert.equal((await db.query('select subscription_status from v2_restaurants')).rows[0].subscription_status,'trialing');
  } finally {await db.close();}
});


test('the same unlisted reviewer cannot turn a sandbox purchase into live access on a production installation',async()=>{
  const db = new PGlite();
  try{
    await install(db,false);
    const owner=await addOwner(db);
    const env={...configuration(),NEXT_PUBLIC_SUPABASE_URL:'https://'+productionRef+'.supabase.co',
      NEXT_PUBLIC_SITE_URL:'https://www.unomesa.com',APPLE_APP_ID:'101',STORE_TEST_RESTAURANT_IDS:randomUUID()};
    delete env.APPLE_SANDBOX_DEPLOYMENT;delete env.APPLE_SANDBOX_PROJECT_REF;delete env.APPLE_PRODUCTION_PROJECT_REF;
    const production='www.unomesa.com', app=fixture(db,env);
    const denied=await app.checkout(owner,'prepare',{},production);
    assert.equal(denied.status,403);assert.equal(denied.body.code,'STORE_TEST_RESTAURANT');
    env.APPLE_BILLING_MODE='live';
    const attempted=await app.checkout(owner,'prepare',{},production);
    assert.equal(attempted.status,200,JSON.stringify(attempted.body));
    app.receipts.set('100',{token:attempted.body.accountToken,product:'com.unomesa.basic.month',until:Date.now()+86400000,renew:1,status:apple.Status.ACTIVE});
    const invalid=await app.checkout(owner,'verify',{reference:'100'},production);
    assert.ok(invalid.status>=400);
    assert.equal((await db.query('select count(*)::int as n from v2_store_purchases')).rows[0].n,0);
    assert.equal((await db.query('select subscription_status from v2_restaurants')).rows[0].subscription_status,'trialing');
  } finally { await db.close(); }
});
