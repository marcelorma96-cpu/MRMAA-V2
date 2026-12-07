const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, generateKeyPairSync, X509Certificate, createHmac, randomBytes} = require('node:crypto');
const {KJUR} = require('jsrsasign');
const jwt = require('jsonwebtoken');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const {PGlite} = require('@electric-sql/pglite');
const apple = require('@apple/app-store-server-library');
const {NextRequest} = require('next/server');

const site = 'https://www.unomesa.com';
const authSigningKey = 'local-postgrest-session-for-integration-tests-only';
const bundle = 'com.unomesa.app';
const basic = 'com.unomesa.basic.month';
const advanced = 'com.unomesa.advanced.branches2.month';
const live = apple.Environment.PRODUCTION, sandbox = apple.Environment.SANDBOX;
const migration = fs.readFileSync('76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql','utf8');

async function install(db, upgrade=true) {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.uid',true),'')::uuid$$;
    CREATE FUNCTION v2_is_support_agent() RETURNS boolean LANGUAGE sql AS 'SELECT false';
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
      lemon_subscription_id text, lemon_customer_id text, stripe_subscription_id text,export_until timestamptz,deletion_scheduled_at timestamptz);
    CREATE TABLE v2_members(restaurant_id uuid,user_id uuid,role text,status text,name text,email text);
    CREATE TABLE v2_payment_accounts(restaurant_id uuid PRIMARY KEY REFERENCES v2_restaurants,
      owner_id uuid NOT NULL, provider text NOT NULL, mode text NOT NULL CHECK(mode IN ('test','live')),
      external_subscription_id text,external_customer_id text,plan_code text,billing_cycle text,UNIQUE(provider,mode,external_subscription_id));
    CREATE TABLE v2_billing_state(restaurant_id uuid PRIMARY KEY,lease_token uuid,lease_until timestamptz,pending_plan_change jsonb);
    CREATE TABLE v2_branches(restaurant_id uuid,root_id uuid,status text,slot int,deleted_at timestamptz);
    CREATE TABLE v2_lemon_checkouts(restaurant_id uuid,expires_at timestamptz,subscription_id text);
    CREATE FUNCTION v2_mfa_session_allowed() RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE FUNCTION v2_take_rate_limit(p_bucket text,p_subject_hash text,p_limit int,p_window_seconds int)
      RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE TABLE v2_creator_identity(user_id uuid);
    CREATE TABLE v2_demo_access_grants(restaurant_id uuid,owner_id uuid,revoked_at timestamptz);
    CREATE FUNCTION v2_billing_acquire(p_restaurant uuid) RETURNS jsonb LANGUAGE sql AS $$
      INSERT INTO v2_billing_state VALUES(p_restaurant, gen_random_uuid(), now() + interval '1 minute')
      ON CONFLICT(restaurant_id) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until
      WHERE v2_billing_state.lease_token IS NULL RETURNING jsonb_build_object('lease_token',lease_token) $$;
  `);
  const installed = require('./fixtures/billing-diagnostic-2026-11-28.json').definitions;
  for (const name of ['v2_is_creator_identity','v2_billing_exempt_before_demo','v2_billing_exempt_single','v2_billing_root','v2_billing_exempt']) await db.exec(installed[name]);
  const bootstrap = require('./fixtures/billing-bootstrap-functions.json');
  for (const name of ['v2_session_is_active','v2_google_registration_state','v2_google_start_trial']) await db.exec(bootstrap[name]);
  await db.exec(fs.readFileSync('64_INGRESO_APPLE.sql','utf8'));
  const branches = fs.readFileSync('56_MULTISUCURSAL.sql','utf8');
  await db.exec(branches.match(/create table if not exists public\.v2_branch_entitlements\([\s\S]*?\n\);/i)[0]);
  await db.exec(branches.match(/create or replace function public\.v2_branch_apply_capacity\([\s\S]*?end \$\$;/i)[0]);
  const access = require('./fixtures/billing-installed-access.json');
  for(const name of ['v2_branch_capacity','v2_branch_enabled','v2_billing_can_write_single','v2_trial_access_allowed_single',
    'v2_billing_can_write','v2_trial_access_allowed','v2_plan_has_schedules','v2_plan_user_limit']) await db.exec(installed[name]);
  for(const name of ['v2_account_billing_single','v2_account_billing']) await db.exec(access[name]);
  await db.exec(fs.readFileSync('55_SUSCRIPCIONES_APPLE_GOOGLE.sql','utf8'));
  if(upgrade) await db.exec(migration);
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
  return {user,restaurant,session};
}

// Recreate only a historical checkout that was already opened by SQL 78–85.
// New checkout requests must go through the current HTTP routes in each test.
async function previousMobileAttempt(db,owner,provider='apple'){
  const attempt=randomUUID();
  const {provider:from,mode,external_subscription_id:external}=(await snapshot(db,owner)).account;
  const lease=(await db.query('select v2_billing_acquire($1) as lease',[owner.restaurant])).rows[0].lease.lease_token;
  try{
    const result=await db.query("select v2_billing_switch_mobile($1,$2,$3,$4,$5,$6,$7,'live',$8) as value",
      [owner.restaurant,owner.user,lease,from,mode,external,provider,attempt]);
    return {...result.rows[0].value,attempt};
  }finally{
    await db.query('update v2_billing_state set lease_token=null,lease_until=null where restaurant_id=$1 and lease_token=$2',[owner.restaurant,lease]);
  }
}

function identifier(name) {
  assert.match(name,/^[a-z_][a-z_0-9]*$/);
  return '"' + name + '"';
}

// Adapter for the PostgREST transport. The handlers' row selections and RPCs execute in PostgreSQL.
function databaseClient(db) {
  return {
    auth:{admin:{async getUserById(id) {
      const {rows}=await db.query('select id,email,email_confirmed_at from auth.users where id=$1',[id]);
      return {data:{user:rows[0]}};
    }},async getUser(token) {
      const user = token.includes('.') ? jwt.verify(token,authSigningKey,{algorithms:['HS256']}).sub : token;
      const {rows} = await db.query('select id,email,email_confirmed_at from auth.users where id=$1',[user]);
      return {data:{user:rows[0]}};
    }},
    async rpc(name,args={}) {
      const keys = Object.keys(args);
      const params = keys.map((k,i)=>identifier(k)+' => $'+(i+1)).join(',');
      try {
        const {rows} = await db.query('select '+identifier(name)+'('+params+') as data',Object.values(args));
        const value=rows[0].data;
        return {data:value instanceof Date ? value.toISOString() : value};
      } catch (error) {
        return {data:null,error:{code:error.code,message:error.message}};
      }
    },
    from(table) {
      let cols = '*', values = [], where = [], changes, insertion, count, selected = false, order = '', limit = '';
      const filter = (key,op,val)=>{
        values.push(val); where.push(identifier(key) + op + '$' + values.length); return query;
      };
      const query = {
        select(fields,options={}) {
          cols = fields === '*' ? '*' : fields.split(',').map(identifier).join(',');
          selected = true;
          count = options.count; return query;
        },
        update(fields){changes=fields;return query;},
        insert(fields){insertion=fields;return query;},
        order(key,{ascending=true}){order=' order by '+identifier(key)+(ascending?' asc':' desc');return query;},
        limit(n){assert.ok(Number.isSafeInteger(n)&&n>0);limit=' limit '+n;return query;},
        gt:(key,val)=>filter(key,'>',val),gte:(key,val)=>filter(key,'>=',val),
        is(key,value){assert.equal(value,null);where.push(identifier(key)+' is null');return query;},
        not(key,op,value){
          assert.equal(op,'is');assert.equal(value,null);
          where.push(identifier(key)+' is not null');return query;
        },
        or(expression){
          const holdColumns=['checkout_id','checkout_url','customer_id','order_id'];
          const hold=holdColumns.map(column=>column+'.not.is.null').join(',')+',expires_at.is.null,expires_at.gte.';
          if(expression.startsWith(hold)){
            const instant=JSON.parse(expression.slice(hold.length));
            assert.ok(Number.isFinite(Date.parse(instant)));
            values.push(instant);
            const evidence=holdColumns.map(column=>identifier(column)+' is not null');
            where.push('('+[...evidence,'expires_at is null','expires_at>=$'+values.length].join(' or ')+')');
            return query;
          }
          const match=/^subscription_id\.is\.null,subscription_id\.neq\.(\d+)$/.exec(expression);
          assert.ok(match,'Unsupported transport filter: '+expression);
          values.push(match[1]);where.push('(subscription_id is null or subscription_id<>$'+values.length+')');
          return query;
        },
        eq:(key,val)=>filter(key,'=',val),neq:(key,val)=>filter(key,'<>',val),
        in:(key,val)=>{values.push(val);where.push(identifier(key)+'=any($'+values.length+'::text[])');return query;},
        async run() {
          const condition = where.length ? ' where '+where.join(' and ') : '';
          if(insertion) {
            const keys=Object.keys(insertion);
            const columns=keys.map(identifier).join(',');
            const binds=keys.map((k,i)=>'$'+(i+1)).join(',');
            await db.query('insert into '+identifier(table)+'('+columns+') values('+binds+')',Object.values(insertion));
            return {data:null};
          }
          if(changes) {
            const set = Object.keys(changes).map((k,i)=>identifier(k)+'=$'+(values.length+i+1)).join(',');
            const {rows}=await db.query('update '+identifier(table)+' set '+set+condition+(selected?' returning '+cols:''),
              [...values,...Object.values(changes)]);
            return {data:selected?rows:null};
          }
          // PostgREST preserves timestamptz precision when it serializes a row (including checkout epochs).
          const select='select '+cols+' from '+identifier(table)+condition+order+limit;
          const {rows}=await db.query('select row_to_json(record) as data from ('+select+') record',values);
          return {data:rows.map(row=>row.data),...(count ? {count:rows.length} : {})};
        },
        async maybeSingle(){const {data}=await query.run();assert.ok(data.length<=1);return {data:data[0]??null};},
        async single(){const result=await query.maybeSingle();assert.ok(result.data);return result;},
        then(resolve,reject){return query.run().then(resolve,reject);}
      };
      return query;
    },
  };
}

// A new trust root and keys exist only for this test process. The real Apple SDK
// checks the certificate chain, ES256 signatures, bundle, app ID and environment.
function certificate(name, issuer, ca, oid) {
  const {publicKey,privateKey} = generateKeyPairSync('ec', {
    namedCurve:'P-256', publicKeyEncoding:{format:'pem',type:'spki'}, privateKeyEncoding:{format:'pem',type:'pkcs8'}
  });
  const extensions = [{extname:'basicConstraints',cA:ca}];
  if(oid) extensions.push({extname:oid,extn:'0500'});
  const pem = new KJUR.asn1.x509.Certificate({
    version:3, serial:{hex:'01'+randomUUID().replaceAll('-','')}, sigalg:'SHA256withECDSA',
    issuer:{str:'/CN='+(issuer?.name || name)},subject:{str:'/CN='+name},
    notbefore:'200101000000Z',notafter:'490101000000Z',sbjpubkey:publicKey,cakey:issuer?.privateKey || privateKey,ext:extensions
  }).getPEM();
  return {name,privateKey,raw:new X509Certificate(pem).raw};
}
function localStore() {
  const root=certificate('Synthetic root',null,true);
  const intermediate=certificate('Intermediate',root,true,'1.2.840.113635.100.6.2.1');
  const leaf=certificate('Transaction signer',intermediate,false,'1.2.840.113635.100.6.11.1');
  const x5c=[leaf,intermediate,root].map(cert=>cert.raw.toString('base64'));
  const signed=payload=>jwt.sign({...payload,signedDate:Date.now()},leaf.privateKey,{algorithm:'ES256',header:{x5c}});
  const receipts = new Map(), latestTransactions=new Map(), calls=[], failures=new Map();
  let ocspChecks=0;
  const key=(env,id)=>env+':'+id;
  function receipt(env,id) {
    const row=receipts.get(key(env,id));
    if(!row) throw new apple.APIException(404,4040010,'Transaction id not found');
    return row;
  }
  function transaction(env,id,deviceFields={}){
    const row=receipt(env,id);
    return signed({environment:env,bundleId:bundle,transactionId:id,originalTransactionId:row.originalId,
      appAccountToken:row.token,productId:row.product,transactionReason:row.reason || 'PURCHASE',purchaseDate:row.started,expiresDate:row.until,revocationDate:row.revocationDate,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',...deviceFields});
  }
  class StoreAPI {
    constructor(_key,_kid,_issuer,bundleId,environment){assert.equal(bundleId,bundle);this.env=environment;}
    async getTransactionInfo(id){
      calls.push({where:this.env,id,method:'lookup'});
      const failure=failures.get(key(this.env,id));if(failure)throw failure;
      return {signedTransactionInfo:transaction(this.env,id)};
    }
    async getAllSubscriptionStatuses(id){
      calls.push({where:this.env,id,method:'state'});
      const latest=latestTransactions.get(key(this.env,id)) || id;
      const row=receipt(this.env,latest);
      return {data:[{lastTransactions:[{originalTransactionId:id,status:row.status,signedTransactionInfo:transaction(this.env,latest),
        signedRenewalInfo:signed({environment:this.env,originalTransactionId:id,autoRenewStatus:row.renew,autoRenewProductId:row.next||row.product})}]}]};
    }
  }
  class Verifier extends apple.SignedDataVerifier {
    constructor(configuredRoots,online,...rest) {
      assert.ok(configuredRoots.length);assert.equal(online,true);
      super([root.raw],true,...rest);
    }
    async checkOCSPStatus(){ ocspChecks++; /* Synthetic certificates have no remote OCSP service. */ }
  }
  return {StoreAPI,Verifier,calls,failures,key,transaction,get ocspChecks(){ return ocspChecks; },
    deviceProof(env,id){return transaction(env,id,{deviceVerification:randomBytes(48).toString('base64'),deviceVerificationNonce:randomUUID()});},
    issue(env,id,token,product,originalId=id){
      const row={token,product,originalId,started:Date.now(),until:Date.now()+2*86400000,renew:1,status:apple.Status.ACTIVE};
      receipts.set(key(env,id),row);return row;
    },
    reportLatest(env,id){
      const row=receipt(env,id);latestTransactions.set(key(env,row.originalId),id);
    },
    notice(env,id){
      return signed({notificationType:'DID_CHANGE_RENEWAL_STATUS',notificationUUID:randomUUID(),version:'2.0',
        data:{environment:env,appAppleId:101,bundleId:bundle,signedTransactionInfo:transaction(env,id)}});
    }
  };
}

function fixture(db, lemonHTTP) {
  const store=localStore(), client=databaseClient(db), modules=new Map();
  const playPurchases=new Map();
  class LocalPlay {
    async getClient() {
      return {request:async({url})=>{
        const prefix='/applications/com.unomesa.android/purchases/subscriptionsv2/tokens/';
        const pathname=new URL(url).pathname;
        if(!pathname.startsWith('/androidpublisher/v3'+prefix))throw new Error('Unexpected Google Play request');
        const data=playPurchases.get(decodeURIComponent(pathname.split('/').pop()));
        if(!data)throw new Error('Unknown Google Play purchase');
        return {data};
      }};
    }
  }
  const env={NEXT_PUBLIC_SITE_URL:site,NEXT_PUBLIC_SUPABASE_URL:'https://db.example.test',
    NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'test-only',APPLE_BILLING_ENABLED:'true',APPLE_BILLING_MODE:'live',
    GOOGLE_PLAY_BILLING_ENABLED:'true',GOOGLE_PLAY_BILLING_MODE:'live',GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:'{}',
    ...(lemonHTTP ? {LEMON_SQUEEZY_MODE:'live',LEMON_SQUEEZY_API_KEY:'test-only',LEMON_SQUEEZY_STORE_ID:'42',
      LEMON_SQUEEZY_VARIANT_BASIC_MONTHLY:'91',LEMON_SQUEEZY_WEBHOOK_SECRET:'synthetic-signature-key'} : {}),
    APPLE_APP_ID:'101',APPLE_PRIVATE_KEY:'test-only',APPLE_KEY_ID:'fixture',APPLE_ISSUER_ID:'fixture'};
  const stubs={'@supabase/supabase-js':{createClient:()=>client},
    'google-auth-library':{...require('google-auth-library'),GoogleAuth:LocalPlay},
    '@apple/app-store-server-library':{...apple,AppStoreServerAPIClient:store.StoreAPI,SignedDataVerifier:store.Verifier}};
  function load(file) {
    if(modules.has(file))return modules.get(file);
    const exports={}; modules.set(file,exports);
    const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const resolve=id=>stubs[id] || (id.startsWith('.') ? load(path.resolve(path.dirname(file),id+'.ts')) :
      id.startsWith('@/') ? load(path.resolve(id.slice(2)+'.ts')) : require(id));
    vm.runInNewContext(code,{exports,require:resolve,process:{env,cwd:process.cwd},Buffer,Date,URL,Error,Request,Response,Headers,
      TextDecoder,TextEncoder,atob,console,URLSearchParams,AbortSignal,fetch:lemonHTTP},{filename:file});
    return exports;
  }
  function request(endpoint,body,user) {
    return new NextRequest(site+endpoint,{method:'POST',headers:{'content-type':'application/json',origin:site,
      ...(user?{authorization:'Bearer '+user}:{})},body:JSON.stringify(body)});
  }
  const storeAction=load(path.resolve('app/api/billing/store/route.ts')).POST;
  const storeWebhook=load(path.resolve('app/api/billing/apple/route.ts')).POST;
  const refreshRoute=load(path.resolve('app/api/billing/refresh/route.ts')).POST;
  const webRoute=load(path.resolve('app/api/billing/checkout/route.ts')).POST;
  const portalRoute=load(path.resolve('app/api/billing/portal/route.ts')).POST;
  const webHook=load(path.resolve('app/api/billing/webhook/route.ts')).POST;
  async function result(route,req){const res=await route(req);return {status:res.status,body:await res.json()};}
  return {store,env,playPurchases,verification:load(path.resolve('lib/store-verification.ts')),
    // The app sends its own authenticated UnoMesa bearer. The environment
    // comes from the signed Apple evidence, never from the request body.
    sessionCheckout(owner,action,details={}){
      const token=jwt.sign({sub:owner.user,session_id:owner.session,role:'authenticated'},authSigningKey,{expiresIn:'1h'});
      return result(storeAction,request('/api/billing/store',{restaurant_id:owner.restaurant,provider:'apple',language:'en',action,...details},token));
    },
    checkout(owner,action,details={}){
      return result(storeAction,request('/api/billing/store',{provider:'apple',plan:'basic',cycle:'month',branches:1,
        restaurant_id:owner.restaurant,action,...details},owner.user));
    },
    webNotify(event){
      const raw=JSON.stringify(event);
      const signature=createHmac('sha256',env.LEMON_SQUEEZY_WEBHOOK_SECRET).update(raw).digest('hex');
      const req=new NextRequest(site+'/api/billing/webhook',{method:'POST',headers:{'content-type':'application/json','x-signature':signature},body:raw});
      return result(webHook,req);
    },
    portal(owner){return result(portalRoute,request('/api/billing/portal',{restaurant_id:owner.restaurant},owner.user));},
    webCheckout(owner){
      return result(webRoute,request('/api/billing/checkout',{restaurant_id:owner.restaurant,plan:'basic',interval:'month',branches:1,language:'en'},owner.user));
    },
    notify(payload){return result(storeWebhook,request('/api/billing/apple',{signedPayload:payload}));},
    refresh(owner){return result(refreshRoute,request('/api/billing/refresh',{restaurant_id:owner.restaurant},owner.user));}
  };
}

function ok(response) {
  assert.equal(response.status,200,JSON.stringify(response.body));
  return response.body;
}
async function snapshot(db,owner) {
  const one=async(sql)=>(await db.query(sql,[owner.restaurant])).rows[0] || null;
  return {
    restaurant:await one('select * from v2_restaurants where id=$1'),
    account:await one('select * from v2_payment_accounts where restaurant_id=$1'),
    entitlement:await one('select * from v2_branch_entitlements where restaurant_id=$1'),
    effectiveCapacity:(await one('select v2_branch_capacity($1) as capacity')).capacity
  };
}
async function shadow(db,owner) {
  return (await db.query('select * from v2_apple_sandbox_accounts where restaurant_id=$1',[owner.restaurant])).rows[0]||null;
}
const notify=(app,env,id)=>app.notify(app.store.notice(env,id));

test('reuses Apple certificate validation while checking every signed payload, environment and app identity',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const app=fixture(db), store=app.store, id='31101';
  store.issue(sandbox,id,randomUUID(),basic);store.issue(live,id,randomUUID(),basic);
  const sandboxVerifier=app.verification.appleVerifier('test');
  const liveVerifier=app.verification.appleVerifier('live');
  assert.notEqual(liveVerifier,sandboxVerifier);
  const proof=store.transaction(sandbox,id);
  await sandboxVerifier.verifyAndDecodeTransaction(proof);
  const initialChecks=store.ocspChecks;assert.ok(initialChecks>0);
  await app.verification.appleVerifier('test').verifyAndDecodeTransaction(store.transaction(sandbox,id));
  assert.equal(store.ocspChecks,initialChecks);
  const fields=proof.split('.');
  fields[1]=Buffer.from(JSON.stringify({...jwt.decode(proof),transactionId:'31102'})).toString('base64url');
  await assert.rejects(sandboxVerifier.verifyAndDecodeTransaction(fields.join('.')));
  await assert.rejects(sandboxVerifier.verifyAndDecodeTransaction(store.transaction(sandbox,id,{bundleId:'com.example.other'})));
  await assert.rejects(sandboxVerifier.verifyAndDecodeTransaction(store.transaction(live,id)));
  const liveNotice=store.notice(live,id);
  await liveVerifier.verifyAndDecodeNotification(liveNotice);
  app.env.APPLE_APP_ID='102';
  const differentApp=app.verification.appleVerifier('live');
  assert.notEqual(differentApp,liveVerifier);
  await assert.rejects(differentApp.verifyAndDecodeNotification(liveNotice));
  assert.equal(app.verification.appleVerifier('test'),sandboxVerifier);
});

test('confirmed Intermediate → Advanced with a distinct transaction ID waits for the current status and restores without rolling back',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await install(db);
  const app=fixture(db);
  for(const environment of [sandbox,live]){
    const owner=await addOwner(db),initial=await snapshot(db,owner);
    const intermediatePlan='com.unomesa.intermediate.month', advancedPlan='com.unomesa.advanced.month';
    const prepared=ok(await app.checkout(owner,'prepare',{plan:'intermediate'}));
    const first=app.store.issue(environment,'8101',prepared.accountToken.toUpperCase(),intermediatePlan);
    first.started=Date.now()-60000;
    const firstResult=ok(await app.checkout(owner,'verify',{reference:'8101',attempt:prepared.attempt}));
    assert.equal(firstResult.status,'active');assert.equal(firstResult.plan,'intermediate');
    assert.equal(prepared.checkoutOwnerId,owner.user);
    assert.ok(Number.isFinite(prepared.checkoutStartedAt));
    assert.equal(firstResult.purchasedAt,first.started);
    assert.ok(firstResult.purchasedAt<prepared.checkoutStartedAt,'old signed purchase is not from the current checkout');
    const upgrade=ok(await app.checkout(owner,'prepare',{plan:'advanced',reference:'8101'}));
    assert.equal(upgrade.replacement,'8101');
    const upgraded=app.store.issue(environment,'8102',prepared.accountToken,advancedPlan,'8101');
    const waiting=await app.checkout(owner,'verify',{reference:'8102',attempt:upgrade.attempt});
    assert.equal(waiting.status,503);assert.equal(waiting.body.code,'STORE_APPLE_SYNC_PENDING');
    const currentPlan=async()=>environment===sandbox?(await shadow(db,owner)).plan_code:(await snapshot(db,owner)).restaurant.plan_code;
    assert.equal(await currentPlan(),'intermediate');
    app.store.reportLatest(environment,'8102');
    for(const reference of ['8102','8102','8101']){
      const result=ok(await app.checkout(owner,'verify',{reference}));
      assert.equal(result.originalTransactionId,'8101');
      assert.equal(result.purchasedAt,reference==='8102'?upgraded.started:undefined,'reconciling an older receipt is not a new customer purchase');
      assert.equal(result.plan,'advanced');assert.equal(result.status,'active');
      assert.equal(await currentPlan(),'advanced');
    }
    upgraded.next=basic;
    const scheduled=ok(await app.checkout(owner,'status',{reference:'8102'}));
    assert.equal(scheduled.plan,'advanced');assert.equal(scheduled.scheduledProductId,basic);
    assert.equal(await currentPlan(),'advanced');
    upgraded.until=Date.now()-1000;
    const newTerm=app.store.issue(environment,'8103',prepared.accountToken,basic,'8101');
    newTerm.reason='RENEWAL';
    app.store.reportLatest(environment,'8103');
    const downgraded=ok(await app.checkout(owner,'status',{reference:'8103'}));
    assert.equal(downgraded.plan,'basic');assert.equal(downgraded.scheduledProductId,undefined);
    assert.equal(await currentPlan(),'basic');
    const {rows}=await db.query("select mode,external_id from v2_store_purchases where restaurant_id=$1",[owner.restaurant]);
    assert.deepEqual(rows,[{mode:environment===sandbox?'test':'live',external_id:'8101'}]);
    if(environment===sandbox)assert.deepEqual(await snapshot(db,owner),initial);
    else assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'active');
  }
});

test('a missing identity, a foreign token, a previously claimed original and overlapping subscriptions have distinct diagnostics',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await install(db);
  const app=fixture(db),owner=await addOwner(db),other=await addOwner(db),newOwner=await addOwner(db);
  const {accountToken}=ok(await app.checkout(owner,'prepare'));
  const otherToken=ok(await app.checkout(other,'prepare')).accountToken;
  const first=app.store.issue(sandbox,'8201',accountToken,basic);
  ok(await app.checkout(owner,'verify',{reference:'8201'}));
  async function expectConflict(who,reference,code,support){
    const result=await app.checkout(who,'verify',{reference});
    assert.equal(result.status,409);assert.equal(result.body.code,code);assert.ok(result.body.error.includes(support),result.body.error);
  }
  await expectConflict(newOwner,'8201','STORE_APPLE_IDENTITY','UM-AP-IDENTITY');
  await expectConflict(other,'8201','STORE_ACCOUNT_MISMATCH','UM-AP-TOKEN');
  app.store.issue(sandbox,'8202',accountToken,advanced);
  await expectConflict(owner,'8202','STORE_APPLE_MULTIPLE_ACTIVE','UM-AP-OVERLAP');
  // Even if Apple now signs the other restaurant's token, the original already has an owner.
  const changed=app.store.issue(sandbox,'8203',otherToken,advanced,'8201');
  changed.started=first.started+1000;
  app.store.reportLatest(sandbox,'8203');
  await expectConflict(other,'8203','STORE_ACCOUNT_MISMATCH','UM-AP-CLAIM-TEST');
  const passive=await app.checkout(other,'status',{reference:'8203'});
  assert.equal(passive.status,409);
  assert.match(passive.body.error,/\bUM-AP-CLAIM-TEST$/);
  const ownerShadow=await shadow(db,owner);
  changed.started=Date.now()-3600000;
  changed.until=Date.now()-1000;
  changed.renew=0;
  for(const status of [apple.Status.BILLING_RETRY,apple.Status.BILLING_GRACE_PERIOD]){
    changed.status=status;
    const unsettled=await app.checkout(other,'status',{reference:'8203'});
    assert.ok(unsettled.status>=400);
    assert.notEqual(unsettled.body.reason,'expired_foreign_sandbox_history');
  }
  changed.status=apple.Status.EXPIRED;
  changed.renew=1;
  await expectConflict(other,'8203','STORE_ACCOUNT_MISMATCH','UM-AP-CLAIM-TEST');
  changed.renew=0;
  for(const action of ['status','verify']){
    const read=ok(await app.checkout(other,action,{reference:'8203',resolveExpiredSandbox:true}));
    assert.equal(read.verified,false);
    assert.equal(read.reason,'expired_foreign_sandbox_history');
    assert.equal(read.finishReference,undefined);
    assert.equal(read.sandboxAccessUntil,undefined);
  }
  const currentAttempt=ok(await app.checkout(other,'prepare'));
  const buying=await app.checkout(other,'verify',{reference:'8203',attempt:currentAttempt.attempt,resolveExpiredSandbox:true});
  assert.equal(buying.status,409);
  assert.match(buying.body.error,/UM-AP-CLAIM-TEST/);
  assert.deepEqual(await shadow(db,owner),ownerShadow);
  assert.equal(await shadow(db,other),null);
  // A different, still-unclaimed chain cannot be claimed by presenting the old owner's
  // exact transaction just because the latest signed state now names this restaurant.
  const historical=app.store.issue(sandbox,'8204',accountToken,basic);
  const nowOwned=app.store.issue(sandbox,'8205',otherToken,advanced,'8204');
  historical.started=nowOwned.started-1000;
  app.store.reportLatest(sandbox,'8205');
  const replay=await app.checkout(other,'verify',{reference:'8204'});
  assert.equal(replay.status,409);assert.equal(replay.body.code,'STORE_ACCOUNT_MISMATCH');
  assert.equal((await shadow(db,owner)).product_id,basic);
  assert.equal(await shadow(db,other),null);assert.equal(await shadow(db,newOwner),null);
  assert.deepEqual((await db.query("select restaurant_id,external_id from v2_store_purchases")).rows,
    [{restaurant_id:owner.restaurant,external_id:'8201'}]);
});

test('a historical Apple account-token mismatch can refresh only a previously verified owner of that exact subscription',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await install(db);
  const app=fixture(db);
  for(const environment of [sandbox,live]){
    const owner=await addOwner(db), neighbor=await addOwner(db);
    const ownerBefore=await snapshot(db,owner), neighborBefore=await snapshot(db,neighbor);
    const currentToken=ok(await app.checkout(owner,'prepare')).accountToken;
    const oldToken=ok(await app.checkout(neighbor,'prepare')).accountToken;
    const oldReference='8501', currentReference='8502';
    const historical=app.store.issue(environment,oldReference,oldToken,basic);
    historical.started=Date.now()-3600000;
    app.store.issue(environment,currentReference,currentToken,basic,oldReference);
    app.store.reportLatest(environment,currentReference);

    // An older receipt alone cannot create or transfer a subscription.
    const first=await app.checkout(owner,'verify',{reference:oldReference});
    assert.equal(first.status,409);
    assert.ok(first.body.error.includes('UM-AP-CHAIN'));
    assert.deepEqual(await snapshot(db,owner),ownerBefore);

    // Restoring the current receipt independently establishes the owner.
    const direct=ok(await app.checkout(owner,'verify',{reference:currentReference}));
    assert.equal(direct.plan,'basic');
    assert.equal(direct.status,'active');
    const overlapping=await app.checkout(owner,'status',{reference:oldReference});
    assert.equal(overlapping.status,409);
    historical.until=Date.now()-10000;
    const fromHistory=ok(await app.checkout(owner,'status',{reference:oldReference}));
    assert.equal(fromHistory.originalTransactionId,oldReference);
    assert.equal(fromHistory.status,'active');
    assert.equal(fromHistory.finishSubmittedTransaction,false);
    assert.equal(fromHistory.mode,environment===sandbox?'test':'live');
    if(environment===sandbox)assert.deepEqual(await snapshot(db,owner),ownerBefore);
    else assert.equal((await snapshot(db,owner)).restaurant.plan_code,'basic');

    // Same store lineage, different logged-in restaurant, including the historical holder.
    for(const reference of [oldReference,currentReference]){
      assert.equal((await app.checkout(neighbor,'verify',{reference})).status,409);
    }
    assert.equal(await shadow(db,neighbor),null);
    assert.deepEqual(await snapshot(db,neighbor),neighborBefore);
  }
});

test('native Apple checkout receives only its restaurant’s verified originals and recovers an owned legacy renewal without buying twice',async t=>{
  const db=new PGlite();t.after(()=>db.close());await install(db);
  for(const file of fs.readdirSync('.').filter(name=>/^(77|78|79|80|81|82)_.*\.sql$/.test(name)).sort()){
    await db.exec(fs.readFileSync(file,'utf8'));
  }
  const app=fixture(db),owner=await addOwner(db),neighbor=await addOwner(db);
  const untouched=await snapshot(db,neighbor);
  const request=(who,details={})=>app.checkout(who,'prepare',{appleOwnershipHints:true,...details});
  const first=ok(await request(owner));
  const other=ok(await request(neighbor));
  assert.deepEqual(first.appleBoundOriginals??{},{});
  assert.deepEqual(other.appleBoundOriginals??{},{});
  // The local copy may supply fabricated bindings. Only verified database rows establish one.
  const injected=ok(await request(neighbor,{appleBoundOriginals:{test:'301001',live:'302001'}}));
  assert.deepEqual(injected.appleBoundOriginals??{},{});
  const bindings={};
  for(const [environment,mode,original,renewal] of [
    [sandbox,'test','301001','301002'],[live,'live','302001','302002']
  ]){
    // Establish the chain through the regular signed sale with the correct token.
    const start=ok(await request(owner));
    const originalTx=app.store.issue(environment,original,start.accountToken,basic);
    originalTx.started-=3600000;
    assert.equal(ok(await app.checkout(owner,'verify',{reference:original,attempt:start.attempt})).verified,true);
    bindings[mode]=original;
    const current=ok(await request(owner));
    assert.deepEqual(current.appleBoundOriginals,bindings);
    assert.deepEqual(ok(await request(neighbor)).appleBoundOriginals??{},{});
    assert.ok((await request({restaurant:owner.restaurant,user:neighbor.user})).status>=400);
    // A previously verified chain may be returned by StoreKit without a usable per-transaction token.
    const signed=app.store.issue(environment,renewal,undefined,basic,original);
    app.store.reportLatest(environment,renewal);
    for(const currentToken of [undefined,randomUUID()]){
      signed.token=currentToken;
      const recovery=ok(await request(owner));
      assert.equal(recovery.appleBoundOriginals?.[mode],original,'Apple signed the chain already attributed to the owner');
      assert.equal(recovery.appleBoundTransactionIds?.[mode],renewal,'native must compare the exact verified current transaction');
      const result=ok(await app.checkout(owner,'status',{reference:renewal}));
      assert.equal(result.mode,mode);assert.equal(result.originalTransactionId,original);
      assert.equal(result.status,'active');assert.equal(result.productId,basic);
      const same=await request(owner,{reference:renewal});
      assert.equal(same.status,409,'the currently paid plan never opens a second checkout');
      assert.equal(same.body.attempt,undefined);
      const denied=await app.checkout(neighbor,'status',{reference:renewal});
      assert.ok(denied.status>=400,'an unbound restaurant cannot claim a signed legacy renewal');
    }
    // A signed current token positively linked to a different existing restaurant is a conflict.
    signed.token=other.accountToken;
    const crossed=await app.checkout(owner,'status',{reference:renewal});
    assert.ok(crossed.status>=400,'another known restaurant identity overrides any recovery hint');
    assert.notEqual(crossed.body.verified,true);
    assert.deepEqual(await snapshot(db,neighbor),untouched);
    assert.equal(await shadow(db,neighbor),null);
    const rows=await db.query("select count(*)::int as n from v2_store_purchases where restaurant_id=$1 and provider='apple' and mode=$2",[owner.restaurant,mode]);
    assert.equal(rows.rows[0].n,1,'restoring or rejecting never creates a duplicate subscription');
    signed.token=first.accountToken;
  }
});

test('an expired sandbox receipt redelivered by purchase can be acknowledged before a new subscription, without changing either commercial trial',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await install(db);
  const app=fixture(db), owner=await addOwner(db), neighbor=await addOwner(db);
  const ownerBefore=await snapshot(db,owner), neighborBefore=await snapshot(db,neighbor);
  const first=ok(await app.checkout(owner,'prepare'));
  const neighborCheckout=ok(await app.checkout(neighbor,'prepare'));
  const neighborToken=neighborCheckout.accountToken;
  const reference='8511', renewal='8512';
  const old=app.store.issue(sandbox,reference,first.accountToken,basic);
  const latest=app.store.issue(sandbox,renewal,neighborToken,basic,reference);
  const now=Date.now();
  old.started=now-7200000;old.until=now-3600000;old.renew=0;old.status=apple.Status.EXPIRED;
  latest.started=now-3600000;latest.until=now-60000;latest.renew=0;latest.status=apple.Status.EXPIRED;
  app.store.reportLatest(sandbox,renewal);
  const passive=ok(await app.checkout(owner,'status',{reference}));
  assert.equal(passive.verified,false);
  assert.equal(passive.finishReference,undefined);
  const wrongRestaurant=await app.checkout(neighbor,'verify',{reference,attempt:neighborCheckout.attempt,resolveExpiredSandbox:true});
  assert.equal(wrongRestaurant.body.finishReference,undefined);
  const wrongAttempt=await app.checkout(owner,'verify',{reference,attempt:neighborCheckout.attempt,resolveExpiredSandbox:true});
  assert.equal(wrongAttempt.body.finishReference,undefined);
  const replay=ok(await app.checkout(owner,'verify',{reference,attempt:first.attempt,resolveExpiredSandbox:true}));
  assert.equal(replay.verified,false);
  assert.equal(replay.reason,'expired_sandbox_transaction');
  assert.equal(replay.finishReference,reference);
  assert.deepEqual(await snapshot(db,owner),ownerBefore);
  assert.deepEqual(await snapshot(db,neighbor),neighborBefore);
  // A separate explicit checkout now receives a fresh transaction.
  const next=ok(await app.checkout(owner,'prepare'));
  app.store.issue(sandbox,'8513',next.accountToken,basic);
  const paid=ok(await app.checkout(owner,'verify',{reference:'8513',attempt:next.attempt}));
  assert.equal(paid.status,'active');assert.equal(paid.plan,'basic');assert.equal(paid.mode,'test');
  assert.equal((await shadow(db,owner)).external_subscription_id,'8513');
  assert.equal(await shadow(db,neighbor),null);
  assert.deepEqual(await snapshot(db,owner),ownerBefore);
  assert.deepEqual(await snapshot(db,neighbor),neighborBefore);
});

test('two new owners open Apple checkout on the same site and sandbox subscriptions never change either restaurant’s paid access',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await install(db);
  const app=fixture(db), first=await addOwner(db), second=await addOwner(db);
  const beforeFirst=await snapshot(db,first), beforeSecond=await snapshot(db,second);
  const duplicate=()=>app.checkout(first,'prepare');
  const prepared=ok(await duplicate()), secondPrepared=ok(await app.checkout(second,'prepare'));
  assert.notEqual(prepared.accountToken,secondPrepared.accountToken);
  assert.equal(ok(await duplicate()).accountToken,prepared.accountToken);
  // A cancelled native payment sheet never submits a transaction. Reopening it
  // uses the same token without binding the account or granting a plan.
  assert.deepEqual(await snapshot(db,first),beforeFirst);
  assert.deepEqual(await snapshot(db,second),beforeSecond);
  assert.equal(await shadow(db,first),null);
  assert.equal(app.store.calls.length,0);
  assert.equal((await app.checkout({...first,user:second.user},'prepare')).status,403);
  const purchase=app.store.issue(sandbox,'101',prepared.accountToken,advanced);
  const checkout=ok(await app.checkout(first,'verify',{reference:'101'}));
  assert.equal(checkout.verified,true);assert.equal(checkout.mode,'test');
  assert.equal(checkout.productId,advanced);assert.equal(checkout.branches,2);
  assert.deepEqual(app.store.calls.filter(c=>c.method==='lookup').map(c=>c.where),[live,sandbox]);
  assert.equal((await shadow(db,first)).capacity,2);
  const publicStatus=ok(await app.checkout(first,'status'));
  assert.equal(publicStatus.verified,false);assert.equal(publicStatus.reason,'no_subscription');
  const storeStatus=ok(await app.checkout(first,'status',{reference:'101'}));
  assert.equal(storeStatus.mode,'test');assert.equal(storeStatus.productId,advanced);
  // The native layer provides its current transaction when switching packages.
  const downgrade=ok(await app.checkout(first,'prepare',{reference:'101'}));
  assert.equal(downgrade.replacement,'101');assert.equal(downgrade.replacementMode,'deferred');
  assert.equal((await app.checkout(first,'prepare',{plan:'advanced',branches:2,reference:'101'})).status,409);
  assert.deepEqual(await snapshot(db,first),beforeFirst);
  assert.equal((await app.checkout(second,'verify',{reference:'101'})).status,409);
  assert.equal(await shadow(db,second),null);
  app.store.issue(sandbox,'102',secondPrepared.accountToken,basic);
  assert.equal(ok(await app.checkout(second,'verify',{reference:'102'})).mode,'test');
  const secondShadow=await shadow(db,second);
  // A downgrade is scheduled until Apple reports that the product actually changed.
  purchase.next=basic;
  assert.equal(ok(await notify(app,sandbox,'101')).scheduledProductId,basic);
  assert.equal((await shadow(db,first)).product_id,advanced);
  purchase.product=basic;purchase.renew=0;
  assert.equal(ok(await notify(app,sandbox,'101')).status,'active');
  const stopped=await shadow(db,first);
  assert.equal(stopped.cancel_at_period_end,true);assert.equal(stopped.product_id,basic);
  const restored=ok(await app.checkout(first,'verify',{reference:'101'}));
  assert.equal(restored.status,'active');assert.equal(restored.mode,'test');
  purchase.status=apple.Status.EXPIRED;purchase.until=Date.now()-10000;
  assert.equal(ok(await notify(app,sandbox,'101')).status,'cancelled');
  assert.equal((await shadow(db,first)).is_ended,true);
  assert.deepEqual(await shadow(db,second),secondShadow);
  assert.deepEqual(await snapshot(db,first),beforeFirst);
  assert.deepEqual(await snapshot(db,second),beforeSecond);
});

test('after a sandbox purchase the same owner can buy, restore, change plans and cancel a real subscription; late sandbox delivery stays separate',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await install(db);
  const app=fixture(db), owner=await addOwner(db), bystander=await addOwner(db);
  const otherState=await snapshot(db,bystander), initial=await snapshot(db,owner);
  const {accountToken}=ok(await app.checkout(owner,'prepare'));
  const free=app.store.issue(sandbox,'201',accountToken,advanced);
  assert.equal(ok(await app.checkout(owner,'verify',{reference:'201'})).mode,'test');
  const again=ok(await app.checkout(owner,'prepare',{plan:'basic'}));
  assert.equal(again.accountToken,accountToken);
  assert.deepEqual(await snapshot(db,owner),initial);
  const paid=app.store.issue(live,'202',accountToken,basic);
  const bought=ok(await app.checkout(owner,'verify',{reference:'202'}));
  assert.equal(bought.verified,true);assert.equal(bought.mode,'live');
  let canonical=await snapshot(db,owner);
  assert.equal(canonical.restaurant.subscription_status,'active');assert.equal(canonical.restaurant.plan_code,'basic');
  assert.equal(canonical.account.external_subscription_id,'202');assert.equal(canonical.account.mode,'live');
  assert.equal(canonical.effectiveCapacity,1);
  // Apple can temporarily omit its renewal preference while a purchase remains active.
  // Persist the last explicit preference for this exact source, independently in both environments.
  for(const [env,original,purchase,stored] of [
    [live,'202',paid,async()=> (await snapshot(db,owner)).restaurant.billing_cancel_at_period_end],
    [sandbox,'201',free,async()=> (await shadow(db,owner)).cancel_at_period_end],
  ]){
    for(const [preference,expected] of [[undefined,false],[0,true],[undefined,true],[1,false],[undefined,false]]){
      purchase.renew=preference;
      const result=ok(await notify(app,env,original));
      assert.equal(result.status,'active');
      assert.equal(await stored(),expected);
    }
    purchase.renew=1;
  }
  assert.equal(ok(await app.checkout(owner,'verify',{reference:'202'})).mode,'live');
  const change=ok(await app.checkout(owner,'prepare',{plan:'advanced',branches:2,reference:'202'}));
  assert.equal(change.productId,advanced);assert.equal(change.replacement,'202');assert.equal(change.replacementMode,'immediate');
  paid.product=advanced;
  assert.equal(ok(await app.checkout(owner,'verify',{reference:'202'})).branches,2);
  assert.equal((await snapshot(db,owner)).effectiveCapacity,2);
  paid.next=basic;
  assert.equal(ok(await notify(app,live,'202')).scheduledProductId,basic);
  assert.equal((await snapshot(db,owner)).restaurant.plan_code,'advanced');
  paid.renew=0;
  assert.equal(ok(await notify(app,live,'202')).status,'active');
  const refreshed=ok(await app.refresh(owner));
  assert.equal(refreshed.mode,'live');assert.equal(refreshed.status,'active');
  canonical=await snapshot(db,owner);
  assert.equal(canonical.restaurant.billing_cancel_at_period_end,true);
  free.product=basic;free.renew=0;free.status=apple.Status.EXPIRED;free.until=Date.now()-3600000;
  const shadowUpdate=ok(await notify(app,sandbox,'201'));
  assert.equal(shadowUpdate.mode,'test');
  assert.equal((await shadow(db,owner)).is_ended,true);
  assert.deepEqual(await snapshot(db,owner),canonical);
  paid.status=apple.Status.EXPIRED;paid.until=Date.now()-1000;
  assert.equal(ok(await notify(app,live,'202')).status,'cancelled');
  assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'cancelled');
  const newPaid=app.store.issue(live,'203',accountToken,basic);
  newPaid.started=paid.until+1;
  assert.equal(ok(await app.checkout(owner,'verify',{reference:'203'})).verified,true);
  assert.equal(ok(await notify(app,live,'202')).reason,'superseded');
  assert.equal(ok(await app.checkout(owner,'verify',{reference:'202'})).reason,'superseded');
  assert.equal((await snapshot(db,owner)).account.external_subscription_id,'203');
  assert.equal(ok(await app.checkout(owner,'status')).productId,basic);
  assert.deepEqual(await snapshot(db,bystander),otherState);
});

test('TestFlight before the first public release verifies Basic and recovers it on reopening when Apple production returns 401',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await install(db);
  const app=fixture(db), owner=await addOwner(db), neighbor=await addOwner(db);
  const before=await snapshot(db,owner), other=await snapshot(db,neighbor);
  const prepared=ok(await app.checkout(owner,'prepare'));
  const reference='8401';
  app.store.issue(sandbox,reference,prepared.accountToken,basic);
  app.store.failures.set(app.store.key(live,reference),new apple.APIException(401));
  for(const action of ['verify','status','verify']){
    const response=ok(await app.checkout(owner,action,{reference,...(action==='verify'?{attempt:prepared.attempt}:{})}));
    assert.equal(response.verified,true);
    assert.equal(response.mode,'test');
    assert.equal(response.status,'active');
    assert.equal(response.plan,'basic');
  }
  assert.equal((await shadow(db,owner)).product_id,basic);
  assert.equal((await shadow(db,owner)).external_subscription_id,reference);
  assert.deepEqual(await snapshot(db,owner),before);
  ok(await app.checkout(neighbor,'prepare'));
  assert.equal((await app.checkout(neighbor,'verify',{reference})).status,409);
  assert.equal(await shadow(db,neighbor),null);
  assert.deepEqual(await snapshot(db,neighbor),other);
  // An established, commercially paid plan stays tied to its production source.
  const real=ok(await app.checkout(owner,'prepare',{plan:'advanced'}));
  app.store.issue(live,'8402',real.accountToken,'com.unomesa.advanced.month');
  assert.equal(ok(await app.checkout(owner,'verify',{reference:'8402',attempt:real.attempt})).mode,'live');
  const paid=await snapshot(db,owner);
  app.store.calls.length=0;
  app.store.failures.set(app.store.key(live,'8402'),new apple.APIException(401));
  assert.ok((await app.refresh(owner)).status>=400);
  assert.deepEqual(app.store.calls.map(call=>call.where),[live]);
  assert.deepEqual(await snapshot(db,owner),paid);
});

async function installSessionSchema(db) {
  await require('./helpers/apple-session-branch-schema.cjs').installBranchSchema(db);
  const branches=require('./fixtures/branch-installed-access.json');
  const historical=require('./fixtures/tenant-isolation-snapshot-2026-10-29.json');
  await db.exec(`
    create function auth.role() returns text language sql as $$select current_setting('test.role',true)$$;
    create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id',current_setting('test.sid',true))$$;
    create table v2_support_grants(restaurant_id uuid,agent_id uuid,revoked_at timestamptz,expires_at timestamptz);
    create function v2_support_role(uuid) returns text language sql as 'select null::text';
    create table v2_clients(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references v2_restaurants,name text);
    alter table v2_clients enable row level security;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(branches.v2_accessible_restaurants);
  await db.exec(branches.v2_guard_paid_write);
  await db.exec(historical.v2_guard_tenant_reference);
  await require('./helpers/apple-session-reservations.cjs').installSessionReservations(db);
  const targetTables=['v2_clients','v2_reservations'];
  for(const trigger of historical.triggers.filter(row=>targetTables.includes(row.table)))await db.exec(trigger.definition);
  for(const table of targetTables)await db.exec('create trigger billing_guard before insert or update or delete on '+identifier(table)+' for each row execute function v2_guard_paid_write()');
  for(const rule of historical.policies.filter(row=>targetTables.includes(row.table))){
    const using=rule.using?' using ('+rule.using+')':'',check=rule.with_check?' with check ('+rule.with_check+')':'';
    await db.exec('create policy '+identifier(rule.name)+' on '+identifier(rule.table)+' as '+rule.permissive+' for '+rule.command+' to '+rule.roles.join(',')+using+check);
  }
  for(const grant of historical.grants.filter(row=>targetTables.includes(row.table)))await db.exec('grant '+grant.privilege+' on '+identifier(grant.table)+' to '+grant.role);
}

async function expiredWebRestaurant(t) {
  const db=new PGlite();t.after(()=>db.close());await install(db);
  await installSessionSchema(db);
  for(const number of [77,78,79,80,81,82,83]){
    const file=fs.readdirSync('.').find(name=>name.startsWith(number+'_')&&name.endsWith('.sql'));
    await db.exec(fs.readFileSync(file,'utf8'));
  }
  const owner=await addOwner(db),neighbor=await addOwner(db);
  await db.exec(`alter table v2_lemon_checkouts add column owner_id uuid,add column owner_email text,
    add column customer_id text,add column store_id text`);
  const app=fixture(db,async(url,init)=>{
    const resource=new URL(url);
    assert.equal(resource.origin,'https://api.lemonsqueezy.com');assert.equal(init.method,'GET');
    const identity={test_mode:false,customer_id:'49002',store_id:42};
    if(resource.pathname==='/v1/subscription-invoices'){
      assert.equal(resource.searchParams.get('filter[subscription_id]'),'49001');
      return Response.json({data:[{type:'subscription-invoices',id:'49004',attributes:{...identity,subscription_id:'49001',
        status:'paid',billing_reason:'renewal',currency:'USD'}}]});
    }
    assert.equal(resource.pathname,'/v1/subscriptions/49001');
    return Response.json({data:{type:'subscriptions',id:'49001',attributes:{...identity,order_id:'49003',
      user_email:owner.user+'@example.test',status:'expired',ends_at:new Date(Date.now()-7*86400000).toISOString()}}});
  });
  const anotherDevice={...owner,session:randomUUID()};
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[anotherDevice.session,owner.user]);
  async function as(person,work) {
    await db.query("select set_config('test.uid',$1,false),set_config('test.sid',$2,false),set_config('test.role','authenticated',false)",[person.user,person.session]);
    await db.exec('set role authenticated');
    try{return await work();}finally{await db.exec('reset role');}
  }
  const access=(person,restaurant=owner.restaurant)=>as(person,async()=>(await db.query('select v2_application_access($1) as value',[restaurant])).rows[0].value);
  const addClient=(person,restaurant)=>as(person,()=>db.query('insert into v2_clients(restaurant_id,name) values($1,$2) returning id,name',[restaurant,'Synthetic guest']));
  async function checkout(person,action,details){
    // User-scoped RPCs use the user's JWT; the fixture connects as postgres for service-only RPCs.
    await db.query("select set_config('test.uid',$1,false),set_config('test.sid',$2,false),set_config('test.role','service_role',false)",[person.user,person.session]);
    return app.sessionCheckout(person,action,details);
  }
  const receipt='568110',sku='com.unomesa.intermediate.month',lastWeek=new Date(Date.now()-7*86400000).toISOString();
  await db.query(`update v2_restaurants set access_status='cancelled',subscription_status='cancelled',trial_ends_at=$2,
    billing_current_period_end=$2,lemon_subscription_id='49001',lemon_customer_id='49002' where id=$1`,[owner.restaurant,lastWeek]);
  await db.query(`insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id,external_customer_id,plan_code,billing_cycle)
    values($1,$2,'lemon_squeezy','live','49001','49002','advanced','month')`,[owner.restaurant,owner.user]);
  const lease=(await db.query('select v2_billing_acquire($1) as lock',[owner.restaurant])).rows[0].lock.lease_token;
  await db.query("select v2_billing_mark_lemon_terminal($1,$2,'live','49001',true)",[owner.restaurant,lease]);
  await db.query('update v2_billing_state set lease_token=null,lease_until=null where restaurant_id=$1',[owner.restaurant]);
  const neighborBefore=await snapshot(db,neighbor);
  assert.equal((await access(owner)).can_write,false);
  await assert.rejects(addClient(owner,owner.restaurant),/suscrip|row-level/i);
  return {db,owner,neighbor,anotherDevice,app,as,checkout,access,addClient,neighborBefore,receipt,sku,lastWeek};
}

test('an already issued legacy Apple checkout can validate its signed receipt and recover a previous device session',async t=>{
  const {db,owner,neighbor,anotherDevice,app,as,checkout,access,addClient,neighborBefore,receipt,sku,lastWeek}=await expiredWebRestaurant(t);
  const offer=await previousMobileAttempt(db,owner);
  ok(await checkout(owner,'arm_handoff',{attempt:offer.attempt,switchStartedAt:offer.switchStartedAt}));
  // Migration 78 records the customer-requested handoff; the subsequent Sandbox
  // verification must not create a commercial payment or move the paid end date.
  const before=await snapshot(db,owner);
  const tx=app.store.issue(sandbox,receipt,offer.accountToken,sku);
  const oldBuild=ok(await checkout(owner,'verify',{reference:receipt,attempt:offer.attempt}));
  assert.equal(oldBuild.verified,true);assert.equal(oldBuild.mode,'test');assert.equal(oldBuild.sandboxAccessUntil,undefined);
  assert.equal(oldBuild.sandboxAccessDiagnostic,'UM-AP-SESSION-DEVICE');
  assert.equal((await access(owner)).can_write,false);
  const deviceProof=app.store.deviceProof(sandbox,receipt);
  // A verified Apple subscription on a deployment missing the session migration
  // stays recoverable under the same receipt, with an actionable setup diagnostic.
  const signature='(uuid,uuid,uuid,text,text,timestamptz)';
  await db.exec('alter function v2_apple_activate_session'+signature+' rename to session_grant_fixture');
  try {
    const pending=ok(await checkout(owner,'verify',{reference:receipt,deviceProof,attempt:offer.attempt}));
    assert.equal(pending.verified,true);assert.equal(pending.sandboxAccessUntil,undefined);
    assert.equal(pending.sandboxAccessPending,true);assert.equal(pending.sandboxAccessReason,'access_setup');
    assert.equal(pending.sandboxAccessDiagnostic,'UM-AP-SESSION-SETUP');
    assert.equal((await access(owner)).can_write,false);
  } finally { await db.exec('alter function session_grant_fixture'+signature+' rename to v2_apple_activate_session'); }
  const verified=ok(await checkout(owner,'verify',{reference:receipt,deviceProof,attempt:offer.attempt}));
  const assertPeriod=result=>{
    assert.equal(result.mode,'test');assert.equal(result.verified,true);
    const deadline=Date.parse(result.sandboxAccessUntil);
    assert.ok(deadline>Date.now()&&deadline<=Date.now()+181000,JSON.stringify(result));
    assert.ok(deadline<=Date.parse(result.ends_at));
  };
  assertPeriod(verified);
  const operative=await access(owner);
  assert.equal(operative.plan_code,'intermediate');assert.equal(operative.can_write,true);assert.equal(operative.sandbox_session,true);
  const guest=(await addClient(owner,owner.restaurant)).rows[0];
  assert.equal(guest.name,'Synthetic guest');
  const booking=randomUUID(),payload={restaurant_id:owner.restaurant,client_id:guest.id,client_name:guest.name,phone:'',
    event_date:'2027-01-10',event_time:'13:00',area:'',area_ids:[],guests:3,menu:'',deposit:0,notes:'',status:'confirmada'};
  const saveBooking=(person,isNew,guests)=>as(person,async()=>(await db.query(
    'select v2_floor_save_reservation($1,$2,$3,$4,null) as saved',
    [owner.restaurant,booking,isNew,{...payload,guests}])).rows[0].saved);
  const bookingRows=person=>as(person,async()=>(await db.query(
    'select id,restaurant_id,guests from v2_reservations where restaurant_id=$1 and id=$2 and deleted_at is null',
    [owner.restaurant,booking])).rows);
  assert.equal((await saveBooking(owner,true,3)).id,booking);
  assert.equal((await saveBooking(owner,false,5)).guests,5);
  const expectedBooking=[{id:booking,restaurant_id:owner.restaurant,guests:5}];
  assert.deepEqual(await bookingRows(owner),expectedBooking);
  assert.deepEqual(await bookingRows(neighbor),[]);
  await assert.rejects(saveBooking(neighbor,false,9),/FLOOR_ACCESS/);
  const commercial=await snapshot(db,owner);
  assert.deepEqual(commercial.restaurant,before.restaurant);
  assert.equal(commercial.account?.external_subscription_id??null,null);
  assert.deepEqual(commercial.entitlement,before.entitlement);
  const archived=(await db.query("select external_subscription_id from v2_billing_source_history where restaurant_id=$1 and provider='lemon_squeezy'",[owner.restaurant])).rows;
  assert.deepEqual(archived,[{external_subscription_id:'49001'}]);
  assert.equal((await access(anotherDevice)).can_write,false);
  await assert.rejects(addClient(anotherDevice,owner.restaurant),/suscrip|row-level/i);
  assert.equal(await access(neighbor),null);
  await assert.rejects(addClient(neighbor,owner.restaurant),/suscrip|row-level/i);
  assert.ok((await checkout({...neighbor,restaurant:owner.restaurant},'status',{reference:receipt})).status>=400);
  assert.ok(!(await checkout(neighbor,'status',{reference:receipt})).body.sandboxAccessUntil);
  assert.deepEqual(await snapshot(db,neighbor),neighborBefore);

  // Restore submits the selected chain once again on the owner's other device.
  assert.ok(!(await checkout(anotherDevice,'status',{reference:receipt})).body.sandboxAccessUntil);
  app.store.issue(sandbox,'568119',randomUUID(),sku);
  const unrelated=await checkout(anotherDevice,'status',{reference:receipt,deviceProof:app.store.deviceProof(sandbox,'568119')});
  assert.ok(!unrelated.body.sandboxAccessUntil);
  assert.equal(unrelated.body.sandboxAccessDiagnostic,'UM-AP-SESSION-RECEIPT');
  assert.equal((await access(anotherDevice)).can_write,false);
  assertPeriod(ok(await checkout(anotherDevice,'verify',{reference:receipt,deviceProof:app.store.deviceProof(sandbox,receipt)})));
  assert.equal((await access(anotherDevice)).sandbox_session,true);
  assert.deepEqual(await bookingRows(anotherDevice),expectedBooking);
  const signedOut=owner.session;
  await db.query('delete from auth.sessions where id=$1 and user_id=$2',[signedOut,owner.user]);
  assert.equal((await access(owner)).can_write,false);
  owner.session=randomUUID();
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[owner.session,owner.user]);
  assert.equal((await access(owner)).can_write,false);
  assertPeriod(ok(await checkout(owner,'status',{reference:receipt,deviceProof:app.store.deviceProof(sandbox,receipt)})));
  assert.deepEqual(await bookingRows(owner),expectedBooking);
  tx.renew=0;
  const cancelling=ok(await checkout(owner,'status',{reference:receipt,deviceProof}));
  assertPeriod(cancelling);assert.equal(cancelling.cancel_at_period_end,true);
  assert.equal((await access(anotherDevice)).can_write,true);
  tx.status=apple.Status.EXPIRED;tx.until=Date.now()-60000;
  ok(await notify(app,sandbox,receipt));
  assert.equal((await access(owner)).can_write,false);assert.equal((await access(anotherDevice)).can_write,false);
  const expired=ok(await checkout(owner,'status',{reference:receipt,deviceProof}));
  assert.equal(expired.can_checkout,true);assert.equal(expired.sandboxAccessUntil,undefined);
  await assert.rejects(addClient(owner,owner.restaurant),/suscrip|row-level/i);
  assert.deepEqual((await snapshot(db,owner)).restaurant,before.restaurant);

  // If the owner reopens TestFlight with an older owned Sandbox transaction
  // while a terminated Lemon binding is retained, status must also deliver the
  // effective current period without altering that commercial binding.
  const former=await addOwner(db);
  const initial=ok(await checkout(former,'prepare',{plan:'basic',cycle:'month',branches:1}));
  const previous=app.store.issue(sandbox,'568120',initial.accountToken,basic);
  previous.started-=86400000;
  ok(await checkout(former,'verify',{reference:'568120',attempt:initial.attempt}));
  await db.query(`update v2_restaurants set access_status='cancelled',subscription_status='cancelled',trial_ends_at=$2,
    billing_current_period_end=$2,lemon_subscription_id='49003',lemon_customer_id='49004' where id=$1`,[former.restaurant,lastWeek]);
  await db.query(`insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id,external_customer_id,plan_code,billing_cycle)
    values($1,$2,'lemon_squeezy','live','49003','49004','basic','month')`,[former.restaurant,former.user]);
  await db.query("update v2_restaurants set access_status='active',subscription_status='active',billing_current_period_end=now()+interval '2 days' where id=$1",[former.restaurant]);
  const activeLemon=await snapshot(db,former);
  const stillPaid=await checkout(former,'verify',{reference:'568120',deviceProof:app.store.deviceProof(sandbox,'568120')});
  assert.equal(stillPaid.status,409);assert.equal(stillPaid.body.code,'STORE_PROVIDER_CHANGED');
  assert.deepEqual(await snapshot(db,former),activeLemon);
  await db.query("update v2_restaurants set access_status='cancelled',subscription_status='cancelled',billing_current_period_end=$2 where id=$1",[former.restaurant,lastWeek]);
  const withoutRelease=await checkout(former,'verify',{reference:'568120',deviceProof:app.store.deviceProof(sandbox,'568120')});
  assert.equal(withoutRelease.status,409);assert.equal(withoutRelease.body.code,'STORE_PROVIDER_CHANGED');
  const formerLease=(await db.query('select v2_billing_acquire($1) as lock',[former.restaurant])).rows[0].lock.lease_token;
  await db.query("select v2_billing_mark_lemon_terminal($1,$2,'live','49003',true)",[former.restaurant,formerLease]);
  await db.query('update v2_billing_state set lease_token=null,lease_until=null where restaurant_id=$1',[former.restaurant]);
  const previousCommercial=await snapshot(db,former),savedShadow=await shadow(db,former);
  // Start this owner's TestFlight session before changing the product in Apple's settings.
  const basicProof=app.store.deviceProof(sandbox,'568120');
  const previousAccess=ok(await checkout(former,'status',{reference:'568120',deviceProof:basicProof}));
  assertPeriod(previousAccess);assert.equal((await access(former,former.restaurant)).plan_code,'basic');
  const renewal=app.store.issue(sandbox,'568121',initial.accountToken,sku,'568120');
  renewal.until=Date.now()+120000;
  app.store.reportLatest(sandbox,'568121');
  // The management sheet can close before StoreKit replaces its previous transaction.
  // A historical receipt cannot grant the upgraded tier. Supply the current signed
  // transaction ID so the client can fetch the corresponding JWS on this device.
  for(const localProof of [basicProof,undefined]){
    const oldReference=ok(await checkout(former,'status',{reference:'568120',deviceProof:localProof}));
    assert.equal(oldReference.plan,'intermediate');
    assert.equal(oldReference.sandboxAccessPending,true);
    assert.equal(oldReference.sandboxAccessUntil,undefined);
    assert.equal(oldReference.sandboxCurrentTransactionId,'568121');
  }
  const mixedEvidence=ok(await checkout(former,'status',{reference:'568121',deviceProof:basicProof}));
  assert.equal(mixedEvidence.sandboxAccessPending,true);
  assert.equal(mixedEvidence.sandboxAccessUntil,undefined);
  assert.equal(mixedEvidence.sandboxCurrentTransactionId,undefined);
  const crossTenant=await checkout({...neighbor,restaurant:former.restaurant},'verify',{reference:'568121',deviceProof:app.store.deviceProof(sandbox,'568121')});
  assert.equal(crossTenant.status,403);
  const foreignOriginal=await checkout(former,'verify',{reference:receipt,deviceProof:app.store.deviceProof(sandbox,receipt)});
  assert.ok(foreignOriginal.status>=400);assert.equal(foreignOriginal.body.sandboxAccessUntil,undefined);
  const noDevice=ok(await checkout(former,'verify',{reference:'568121'}));
  assert.equal(noDevice.sandboxAccessPending,true);assert.equal(noDevice.sandboxAccessUntil,undefined);
  app.store.issue(live,'568122',initial.accountToken,basic);
  const notSandbox=await checkout(former,'verify',{reference:'568122'});
  assert.equal(notSandbox.status,409);assert.equal(notSandbox.body.code,'STORE_PROVIDER_CHANGED');
  const fresh=ok(await checkout(former,'status',{reference:'568121',deviceProof:app.store.deviceProof(sandbox,'568121')}));
  assertPeriod(fresh);assert.equal(fresh.plan,'intermediate');
  const restored=ok(await checkout(former,'verify',{reference:'568121',deviceProof:app.store.deviceProof(sandbox,'568121')}));
  assertPeriod(restored);assert.equal(restored.finishSubmittedTransaction,false);
  const lateAttempt=await checkout(former,'verify',{reference:'568121',attempt:randomUUID(),deviceProof:app.store.deviceProof(sandbox,'568121')});
  assert.equal(lateAttempt.status,409);assert.equal(lateAttempt.body.code,'STORE_PROVIDER_CHANGED');
  assert.equal((await access(former,former.restaurant)).can_write,true);
  assert.deepEqual(await snapshot(db,former),previousCommercial);
  assert.deepEqual(await shadow(db,former),savedShadow);
  // A scheduled downgrade takes effect on the signed renewal, even when the
  // previous plan expires later on the same date shown by the UI.
  renewal.next=basic;
  const beforeDowngrade=ok(await checkout(former,'status',{reference:'568121',deviceProof:app.store.deviceProof(sandbox,'568121')}));
  assertPeriod(beforeDowngrade);assert.equal(beforeDowngrade.scheduledProductId,basic);
  assert.equal(beforeDowngrade.plan,'intermediate');
  assert.equal((await access(former,former.restaurant)).plan_code,'intermediate');
  renewal.until=Date.now()-1000;
  const downgraded=app.store.issue(sandbox,'568123',initial.accountToken,basic,'568120');
  downgraded.reason='RENEWAL';downgraded.until=Date.now()+90000;
  app.store.reportLatest(sandbox,'568123');
  const switched=ok(await checkout(former,'status',{reference:'568123',deviceProof:app.store.deviceProof(sandbox,'568123')}));
  assertPeriod(switched);assert.equal(switched.plan,'basic');assert.equal(switched.scheduledProductId,undefined);
  const effective=await access(former,former.restaurant);
  assert.equal(effective.can_write,true);assert.equal(effective.plan_code,'basic');
  assert.equal(await access(neighbor,former.restaurant),null);
  await addClient(former,former.restaurant);
  assert.deepEqual(await snapshot(db,former),previousCommercial);
  downgraded.status=apple.Status.EXPIRED;downgraded.renew=0;downgraded.until=Date.now()-1000;
  const ended=ok(await checkout(former,'status',{reference:'568123',deviceProof:app.store.deviceProof(sandbox,'568123')}));
  assert.equal(ended.sandboxAccessUntil,undefined);assert.equal((await access(former,former.restaurant)).can_write,false);
  assert.deepEqual(await snapshot(db,former),previousCommercial);

  // The owner re-subscribes in Apple's Settings after expiration. Reopen
  // the original restaurant without creating another checkout inside UnoMesa.
  const resumed=app.store.issue(sandbox,'568124',initial.accountToken,sku,'568120');
  resumed.until=Date.now()+90000;
  app.store.reportLatest(sandbox,'568124');
  const resubscribed=ok(await checkout(former,'verify',{reference:'568124',deviceProof:app.store.deviceProof(sandbox,'568124')}));
  assertPeriod(resubscribed);assert.equal(resubscribed.plan,'intermediate');
  assert.equal((await access(former,former.restaurant)).plan_code,'intermediate');
  assert.deepEqual(await snapshot(db,former),previousCommercial);

  const real=await previousMobileAttempt(db,owner);
  if(real.switchStartedAt)ok(await checkout(owner,'arm_handoff',{attempt:real.attempt,switchStartedAt:real.switchStartedAt}));
  app.store.issue(live,'568112',real.accountToken,basic);
  const paid=ok(await checkout(owner,'verify',{reference:'568112',attempt:real.attempt}));
  assert.equal(paid.mode,'live');assert.equal(paid.sandboxAccessUntil,undefined);
  const current=(await access(anotherDevice));
  assert.equal(current.can_write,true);assert.equal(current.plan_code,'basic');assert.ok(!current.sandbox_session);
  assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'active');
});

test('Apple lookup errors, invalid signatures, another provider and permanent exemptions do not create a store entitlement',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await install(db);
  const app=fixture(db), owner=await addOwner(db);
  const {accountToken}=ok(await app.checkout(owner,'prepare'));
  app.store.issue(sandbox,'301',accountToken,basic);
  const original=await snapshot(db,owner);
  for(const failure of [new Error('temporarily offline'),new apple.APIException(500),new apple.APIException(403),new apple.APIException(429),new apple.APIException(404,4040003)]){
    app.store.calls.length=0;
    app.store.failures.set(app.store.key(live,'301'),failure);
    assert.equal((await app.checkout(owner,'verify',{reference:'301',mode:'test'})).status,503);
    assert.deepEqual(app.store.calls.map(c=>c.where),[live]);
    assert.deepEqual(await snapshot(db,owner),original);
    assert.equal(await shadow(db,owner),null);
  }
  app.store.failures.clear();
  const valid=app.store.notice(sandbox,'301').split('.');
  valid[1]=Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(valid[1],'base64url')),notificationUUID:randomUUID()})).toString('base64url');
  assert.ok((await app.notify(valid.join('.'))).status>=400);
  assert.deepEqual(await snapshot(db,owner),original);assert.equal(await shadow(db,owner),null);
  for(const type of ['creator','demo']){
    const protectedOwner=await addOwner(db);
    if(type==='creator'){
      await db.query('insert into v2_creator_identity values($1)',[protectedOwner.user]);
      await db.query('update v2_restaurants set billing_exempt_user_id=owner_id where id=$1',[protectedOwner.restaurant]);
    }else{
      await db.query('insert into v2_demo_access_grants(restaurant_id,owner_id) values($1,$2)',[protectedOwner.restaurant,protectedOwner.user]);
    }
    const before=await snapshot(db,protectedOwner);
    assert.equal(before.effectiveCapacity,10000);
    assert.ok((await app.checkout(protectedOwner,'prepare')).status>=400);
    assert.deepEqual(await snapshot(db,protectedOwner),before);
    assert.equal(await shadow(db,protectedOwner),null);
  }
  const play=await addOwner(db);
  await db.query("insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id) values($1,$2,'google_play','live','existing-play')",[play.restaurant,play.user]);
  const beforePlay=await snapshot(db,play);
  assert.ok((await app.checkout(play,'prepare')).status>=400);
  assert.deepEqual(await snapshot(db,play),beforePlay);
});

async function paidBeforeUpgrade(db,owner,mode,reference,capacity=2) {
  const result=await db.query('select v2_billing_acquire($1) as state',[owner.restaurant]);
  const lease=result.rows[0].state.lease_token;
  const bind=await db.query("select v2_store_prepare($1,$2,'apple',$3,$4) as token",[owner.restaurant,owner.user,mode,lease]);
  const product=capacity===1?basic:advanced;
  const billed=await db.query("select v2_store_apply($1,$2,'apple',$3,$4,$4,$5,$6,'month',true,now()+interval '2 days',false,false,false) as ok",
    [owner.restaurant,lease,mode,reference,product,capacity===1?'basic':'advanced']);
  assert.equal(billed.rows[0].ok,true);
  await db.query("select v2_branch_apply_capacity($1,$2,'apple',$3,$4)",[owner.restaurant,lease,reference,capacity]);
  await db.query('update v2_billing_state set lease_token=null,lease_until=null where restaurant_id=$1 and lease_token=$2',[owner.restaurant,lease]);
  return bind.rows[0].token;
}

test('the migration can be applied twice to existing records; legacy sandbox reads fall back to the original trial until a real purchase',async t=>{
  const db=new PGlite();t.after(()=>db.close());await install(db,false);
  const legacy=await addOwner(db), openTrial=await addOwner(db), commercial=await addOwner(db), trial=await addOwner(db);
  const creator=await addOwner(db), demo=await addOwner(db), paidViaPlay=await addOwner(db);
  await db.query("update v2_restaurants set trial_ends_at=now()-interval '1 day' where id=$1",[legacy.restaurant]);
  // Use the old store RPCs for the historical rows and the installed exemption functions for the two permanent accounts.
  const legacyToken=await paidBeforeUpgrade(db,legacy,'test','401');
  await paidBeforeUpgrade(db,openTrial,'test','402');
  await paidBeforeUpgrade(db,commercial,'live','403');
  await db.query('insert into v2_creator_identity values($1)',[creator.user]);
  await db.query('update v2_restaurants set billing_exempt_user_id=owner_id,trial_ends_at=null where id=$1',[creator.restaurant]);
  await db.query('insert into v2_demo_access_grants(restaurant_id,owner_id) values($1,$2)',[demo.restaurant,demo.user]);
  await db.query('update v2_restaurants set trial_ends_at=null where id=$1',[demo.restaurant]);
  await db.query("insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id) values($1,$2,'google_play','live','existing-google')",[paidViaPlay.restaurant,paidViaPlay.user]);
  const stable=[commercial,trial,creator,demo,paidViaPlay];
  async function projection(owner) {
    await db.query("select set_config('test.uid',$1,false)",[owner.user]);
    const sql='select v2_account_billing($1) as account,v2_billing_source($1) as source,v2_billing_can_write($1) as writable,v2_branch_capacity($1) as capacity';
    return (await db.query(sql,[owner.restaurant])).rows[0];
  }
  const baseline=new Map();
  for(const owner of stable)baseline.set(owner.restaurant,await projection(owner));
  const before=await projection(legacy);
  assert.equal(before.writable,true);assert.equal(before.capacity,2);
  assert.equal(before.account.subscription_status,'active');assert.equal(before.source.mode,'test');
  const tables=(await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','auth') order by 1,2")).rows;
  async function rowsBeforeMigration(){
    const all={};
    for(const {schemaname,tablename} of tables) {
      const table=identifier(schemaname)+'.'+identifier(tablename);
      all[table]=(await db.query('select to_jsonb(row)::text as data from '+table+' row order by 1')).rows.map(r=>r.data);
    }
    return all;
  }
  const all=await rowsBeforeMigration();
  const oldBinding=(await snapshot(db,legacy)).account;
  for(let i=0;i<2;i++){
    await db.exec(migration);
    assert.deepEqual(await rowsBeforeMigration(),all);
    for(const owner of stable)assert.deepEqual(await projection(owner),baseline.get(owner.restaurant));
  }
  assert.equal((await projection(creator)).account.trial_exempt,true);
  assert.equal((await projection(demo)).account.trial_exempt,true);
  const expired=await projection(legacy);
  assert.equal(expired.account.subscription_status,'trialing');assert.equal(expired.account.billing_current_period_end,null);
  assert.equal(expired.account.trial_ends_at,before.account.trial_ends_at);
  assert.equal(expired.writable,false);assert.equal(expired.capacity,1);
  assert.equal(expired.source.provider,null);assert.equal(expired.source.can_checkout,true);
  const activeTrial=await projection(openTrial);
  assert.equal(activeTrial.account.subscription_status,'trialing');assert.equal(activeTrial.writable,true);assert.equal(activeTrial.capacity,1);
  await db.query("select set_config('test.uid',$1,false)",[commercial.user]);
  assert.equal((await db.query('select v2_account_billing($1) as account',[legacy.restaurant])).rows[0].account,null);
  const app=fixture(db);
  const prepared=ok(await app.checkout(legacy,'prepare'));assert.equal(prepared.accountToken,legacyToken);
  const oldSandbox=app.store.issue(sandbox,'401',legacyToken,advanced);
  assert.equal(ok(await app.checkout(legacy,'verify',{reference:'401'})).mode,'test');
  assert.equal((await projection(legacy)).writable,false);
  app.store.issue(live,'404',legacyToken,basic);
  const purchased=ok(await app.checkout(legacy,'verify',{reference:'404',attempt:prepared.attempt}));
  assert.equal(purchased.mode,'live');
  const now=await projection(legacy);
  assert.equal(now.account.subscription_status,'active');assert.equal(now.writable,true);assert.equal(now.source.mode,'live');
  assert.equal(now.account.plan_code,'basic');
  const archived=(await db.query('select payment_account from v2_apple_legacy_test_bindings where restaurant_id=$1',[legacy.restaurant])).rows[0].payment_account;
  assert.deepEqual(archived,oldBinding);
  oldSandbox.renew=0;
  assert.equal(ok(await notify(app,sandbox,'401')).mode,'test');
  assert.deepEqual(await projection(legacy),now);
  for(const owner of stable)assert.deepEqual(await projection(owner),baseline.get(owner.restaurant));
});

test('a competing web or Play checkout respects the temporary Apple sheet hold, its exact cancellation token, expiry and completed verification',async t=>{
  const db=new PGlite();t.after(()=>db.close());await install(db);
  const owner=await addOwner(db), second=await addOwner(db);
  const app=fixture(db);
  const pin=target=>db.query("insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode) values($1,$2,'lemon_squeezy','live')",[target.restaurant,target.user]);
  const first=ok(await app.checkout(owner,'prepare')), secondSheet=ok(await app.checkout(owner,'prepare'));
  assert.notEqual(first.attempt,secondSheet.attempt);
  assert.equal(ok(await app.checkout(owner,'release_intent',{attempt:first.attempt})).released,false);
  await assert.rejects(pin(owner),/APPLE_CHECKOUT_PENDING/);
  assert.equal(ok(await app.checkout(owner,'release_intent',{attempt:secondSheet.attempt})).released,true);
  await pin(owner);
  assert.ok((await app.checkout(owner,'prepare')).status>=400);
  await db.query("insert into v2_lemon_checkouts values($1,now()+interval '10 minutes')",[second.restaurant]);
  assert.ok((await app.checkout(second,'prepare')).status>=400);
  await db.query("update v2_lemon_checkouts set expires_at=now()-interval '1 minute' where restaurant_id=$1",[second.restaurant]);
  const purchase=ok(await app.checkout(second,'prepare'));
  app.store.issue(sandbox,'501',purchase.accountToken,basic);
  assert.equal(ok(await app.checkout(second,'verify',{reference:'501',attempt:purchase.attempt})).mode,'test');
  const hold=await db.query('select released_at from v2_apple_checkout_intents where restaurant_id=$1',[second.restaurant]);
  assert.ok(hold.rows[0].released_at);
  // An abandoned attempt expires even if the device vanishes before it can report cancellation.
  ok(await app.checkout(second,'prepare'));
  await db.query("update v2_apple_checkout_intents set expires_at=now()-interval '1 minute' where restaurant_id=$1",[second.restaurant]);
  const lease=(await db.query('select v2_billing_acquire($1) as lease',[second.restaurant])).rows[0].lease.lease_token;
  const google=await db.query("select v2_store_prepare($1,$2,'google_play','live',$3) as token",[second.restaurant,second.user,lease]);
  assert.ok(google.rows[0].token);
});

test('Apple and Play retain their individual owners through cancellation, expiry and repurchase',async t=>{
  const db=new PGlite();t.after(()=>db.close());await install(db);
  for(const number of [77,78,79,80,81,82]) {
    await db.exec(fs.readFileSync(fs.readdirSync('.').find(x=>x.startsWith(number+'_')&&x.endsWith('.sql')),'utf8'));
  }
  const app=fixture(db), neighbor=await addOwner(db);
  const untouched=await snapshot(db,neighbor);
  for(const [index,provider] of ['apple','google_play'].entries()){
    const owner=await addOwner(db),other=provider==='apple'?'google_play':'apple';
    const prepare=async()=>{const p=ok(await app.checkout(owner,'prepare',{provider,firstPlayAttempt:true}));
      if(p.switchStartedAt)ok(await app.checkout(owner,'arm_handoff',{provider,attempt:p.attempt,switchStartedAt:p.switchStartedAt}));
      return p;};
    const issue=(id,token)=>{
      if(provider==='apple')return app.store.issue(live,id,token,basic);
      const remote={subscriptionState:'SUBSCRIPTION_STATE_ACTIVE',startTime:new Date().toISOString(),
        externalAccountIdentifiers:{obfuscatedExternalAccountId:token},acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
        lineItems:[{productId:'unomesa_basic',offerDetails:{basePlanId:'monthly'},
          expiryTime:new Date(Date.now()+86400000).toISOString(),autoRenewingPlan:{autoRenewEnabled:true}}]};
      app.playPurchases.set(id,remote);return remote;};
    const first=await prepare(),id=String(98501+index*10),record=issue(id,first.accountToken);
    ok(await app.checkout(owner,'verify',{provider,reference:id,attempt:first.attempt}));
    assert.equal((await snapshot(db,owner)).account.provider,provider);
    if(provider==='apple')record.renew=0;
    else {record.subscriptionState='SUBSCRIPTION_STATE_CANCELED';record.lineItems[0].autoRenewingPlan.autoRenewEnabled=false;}
    assert.equal(ok(await app.refresh(owner)).status,'active');
    assert.equal((await snapshot(db,owner)).restaurant.billing_cancel_at_period_end,true);
    assert.equal((await app.checkout(owner,'prepare',{provider:other})).status,409);
    if(provider==='apple'){record.status=apple.Status.EXPIRED;record.until=Date.now()-60000;}
    else {record.subscriptionState='SUBSCRIPTION_STATE_EXPIRED';record.lineItems[0].expiryTime=new Date(Date.now()-60000).toISOString();}
    assert.equal(ok(await app.refresh(owner)).status,'cancelled');
    const ended=await snapshot(db,owner);
    assert.equal((await app.checkout(owner,'prepare',{provider:other})).status,409);
    assert.deepEqual(await snapshot(db,owner),ended);
    const again=await prepare(),next=String(Number(id)+1);
    issue(next,again.accountToken);
    const active=ok(await app.checkout(owner,'verify',{provider,reference:next,attempt:again.attempt}));
    assert.equal(active.status,'active');
    const renewed=await snapshot(db,owner);assert.equal(renewed.account.provider,provider);
    assert.equal(renewed.restaurant.subscription_status,'active');
    assert.deepEqual(await snapshot(db,neighbor),untouched);
  }
});

test('two overlapping Apple status requests wait for the same restaurant lease and both receive verified state',{timeout:120000},async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await install(db);
  const app=fixture(db), owner=await addOwner(db);
  const {accountToken}=ok(await app.checkout(owner,'prepare'));
  const reference='900901';
  app.store.issue(sandbox,reference,accountToken,basic);
  let enter, release;
  const entered=new Promise(resolve=>{enter=resolve;});
  const held=new Promise(resolve=>{release=resolve;});
  const lookup=app.store.StoreAPI.prototype.getAllSubscriptionStatuses;
  let lookups=0, contended=false;
  app.store.StoreAPI.prototype.getAllSubscriptionStatuses=async function(id){
    if(++lookups===1){enter();await held;}
    return lookup.call(this,id);
  };
  // Release the first signed status lookup only after the second request has
  // actually seen the occupied database lease, independently of timing.
  const query=db.query.bind(db);
  db.query=async function(sql,...args){
    const result=await query(sql,...args);
    if(sql.startsWith('select "v2_billing_acquire"(') && result.rows[0].data===null){
      contended=true;release();
    }
    return result;
  };
  const first=app.checkout(owner,'status',{reference});
  await entered;
  const second=app.checkout(owner,'status',{reference});
  const results=await Promise.all([first,second]);
  assert.equal(contended,true);
  for(const r of results){const state=ok(r);assert.equal(state.verified,true);assert.equal(state.mode,'test');}
  assert.equal((await shadow(db,owner)).plan_code,'basic');
  const {rows}=await db.query("select count(*)::int as n from v2_store_purchases where restaurant_id=$1 and provider='apple' and mode='test'",[owner.restaurant]);
  assert.equal(rows[0].n,1);
  assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'trialing');
});

test('Lemon keeps existing and imported restaurants across expiry; Apple and Play retain renewal ownership',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await install(db);
  await installSessionSchema(db);
  await db.exec(`
    alter table v2_lemon_checkouts add column id uuid default gen_random_uuid(),add column owner_id uuid,
      add column owner_email text,add column customer_id text,add column store_id text,add column variant_id text,
      add column plan_code text,add column billing_cycle text,add column branch_quantity int,
      add column checkout_id text,add column checkout_url text,add column order_id text,add column created_at timestamptz default now();
    alter table v2_restaurants add column restricted_at timestamptz,add column lemon_updated_at timestamptz;
    alter table v2_payment_accounts add column provider_updated_at timestamptz;
    create table v2_billing_events(event_id text primary key, restaurant_id uuid, event_created bigint);
  `);
  await db.exec(fs.readFileSync('tests/fixtures/legacy-lemon-rpcs.sql','utf8'));
  for(const file of ['35_CORREGIR_LEMON_LIVE.sql','77_FIN_PRUEBA_TRAS_COMPRA_MOVIL.sql',
    '78_CAMBIO_DE_PLATAFORMA_AL_VENCER.sql','79_PRIMER_INTENTO_GOOGLE_PLAY.sql',
    '80_RECUPERAR_INTENTO_APPLE.sql','81_PAGO_PENDIENTE_GOOGLE_PLAY.sql','82_AVISO_COBRO_APPLE_POSTERIOR.sql',
    '83_ACCESO_TESTFLIGHT_POR_SESION.sql','84_CICLO_DE_SUSCRIPCIONES.sql','85_ACCESO_TESTFLIGHT_TRAS_REINTENTO_APPLE.sql']){
    await db.exec(fs.readFileSync(file,'utf8'));
  }
  const subscriptions=new Map(),webRequests=[],webLinks=new Map();
  const portalURL='https://pay.unomesa.com/billing/portal';
  const checkoutURL='https://pay.unomesa.com/checkout/synthetic-basic';
  const remote=async(url,init)=>{
    const remoteURL=new URL(url);
    assert.equal(remoteURL.origin,'https://api.lemonsqueezy.com');
    const pathname=remoteURL.pathname;
    const resource=(type,id,attributes)=>({type,id,attributes:{test_mode:false,...attributes}});
    let data;
    if(pathname.startsWith('/v1/subscriptions/')){
      const id=pathname.split('/').pop();
      assert.equal(init.method,'GET');
      assert.ok(subscriptions.has(id));
      data=resource('subscriptions',id,subscriptions.get(id));
    }else if(pathname==='/v1/variants/91'){
      data=resource('variants','91',{product_id:37,status:'published'});
    }else if(pathname==='/v1/products/37'){
      data=resource('products','37',{store_id:42});
    }else if(pathname==='/v1/prices'||pathname==='/v1/prices/17'){
      const price=resource('prices','17',{variant_id:91,category:'subscription',scheme:'standard',unit_price:2500,
        renewal_interval_unit:'month',renewal_interval_quantity:1});
      if(pathname.endsWith('/17'))data=price;
      else {assert.equal(remoteURL.searchParams.get('filter[variant_id]'),'91');data=[price];}
    }else if(pathname==='/v1/subscription-invoices'){
      const id=remoteURL.searchParams.get('filter[subscription_id]'), info=subscriptions.get(id);
      assert.equal(remoteURL.searchParams.get('filter[store_id]'),'42');
      data=[resource('subscription-invoices','333'+id,{customer_id:info.customer_id,subscription_id:id,store_id:42,
        currency:'USD',status:'paid',refunded:false,billing_reason:'initial',updated_at:info.updated_at})];
    }else if(pathname.startsWith('/v1/orders/')){
      const id=pathname.split('/').pop(), related=[...subscriptions.values()].find(sub=>sub.order_id===id);
      assert.ok(related);
      data=resource('orders',id,{customer_id:related.customer_id,store_id:42,status:'paid',updated_at:related.updated_at});
    }else if(pathname==='/v1/orders'){
      assert.equal(remoteURL.searchParams.get('filter[store_id]'),'42');
      data=[];
    }else if(pathname.startsWith('/v1/checkouts/')){
      data=webLinks.get(pathname.split('/').pop());assert.ok(data);
    }else if(pathname==='/v1/checkouts'){
      assert.equal(init.method,'POST');
      const checkout=JSON.parse(init.body).data.attributes;
      webRequests.push(checkout.checkout_data);
      data=resource('checkouts','141'+webRequests.length,{url:checkoutURL,store_id:42,variant_id:91,
        checkout_data:checkout.checkout_data,expires_at:checkout.expires_at,preview:{currency:'USD',subtotal:2500,discount_total:0}});
      webLinks.set(data.id,data);
    }else throw new Error('Unexpected billing request: '+pathname);
    return Response.json({data});
  };
  const app=fixture(db,remote);
  const settleWeb=async(owner)=>{
    const rid=owner.restaurant, reference=String(80000+webRequests.length), customer=String(90000+webRequests.length);
    const info=webRequests.at(-1);
    assert.equal(info.custom.restaurant_id,rid);
    const stamp=new Date().toISOString();
    const subscription={urls:{customer_portal:portalURL},test_mode:false,store_id:42,customer_id:customer,variant_id:91,order_id:'1'+reference,user_email:info.email,
      status:'active',cancelled:false,created_at:stamp,updated_at:stamp,renews_at:new Date(Date.now()+86400000).toISOString(),
      first_subscription_item:{price_id:17,quantity:1}};
    subscriptions.set(reference,subscription);
    const event={meta:{event_name:'subscription_created',custom_data:info.custom},
      data:{type:'subscriptions',id:reference,attributes:subscription}};
    assert.equal(ok(await app.webNotify(event)).received,true);
    const purchased=await snapshot(db,owner);
    assert.equal(purchased.account.external_subscription_id,reference);
    assert.equal(purchased.account.provider,'lemon_squeezy');
    assert.equal(purchased.restaurant.subscription_status,'active');assert.equal(purchased.restaurant.plan_code,'basic');
    return purchased;
  };
  const neighbor=await addOwner(db), untouched=await snapshot(db,neighbor);
  for(const [index,hadCheckout] of [true,false].entries()){
    const owner=await addOwner(db),email=owner.user+'@example.test';
    let id=String(21000+index),customer=String(23000+index);
    if(hadCheckout){
      assert.equal(ok(await app.webCheckout(owner)).url,checkoutURL);
      const first=await settleWeb(owner);
      id=first.account.external_subscription_id;customer=first.account.external_customer_id;
    }else{
      await db.query(`insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id,external_customer_id,plan_code,billing_cycle)
        values($1,$2,'lemon_squeezy','live',$3,$4,'intermediate','month')`,[owner.restaurant,owner.user,id,customer]);
    }
    const nextWeek=new Date(Date.now()+604800000).toISOString();
    const lastWeek=new Date(Date.now()-604800000).toISOString();
    const attrs={urls:{customer_portal:portalURL},customer_id:customer,order_id:String(24000+index),store_id:42,user_email:email,...subscriptions.get(id),
      status:'cancelled',cancelled:true,ends_at:nextWeek,updated_at:new Date().toISOString()};
    subscriptions.set(id,attrs);
    await db.query(`update v2_restaurants set subscription_status='active',access_status='active',
      lemon_subscription_id=$2,lemon_customer_id=$3,billing_cancel_at_period_end=true,billing_current_period_end=$4
      where id=$1`,[owner.restaurant,id,customer,nextWeek]);
    const before=await snapshot(db,owner);
    for(const provider of ['apple','google_play'])
      assert.equal((await app.checkout(owner,'prepare',{provider})).status,409);
    assert.deepEqual(await snapshot(db,owner),before);

    attrs.status='expired';attrs.ends_at=lastWeek;attrs.updated_at=new Date().toISOString();
    await db.query("update v2_restaurants set billing_current_period_end=$2 where id=$1",[owner.restaurant,lastWeek]);
    assert.equal(ok(await app.refresh(owner)).can_checkout,true);
    assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'cancelled');
    const eventCount=async()=>(await db.query("select count(*)::int as n from v2_billing_events where restaurant_id=$1",[owner.restaurant])).rows[0].n;
    const recorded=await eventCount();assert.ok(recorded>=1);
    assert.equal(ok(await app.refresh(owner)).can_checkout,true);assert.equal(await eventCount(),recorded);
    const ended=await snapshot(db,owner);
    for(const provider of ['apple','google_play'])
      assert.equal((await app.checkout(owner,'prepare',{provider})).status,409);
    assert.deepEqual(await snapshot(db,owner),ended);
    let oldPortal;
    if(!hadCheckout){
      // The previous release allowed the owner to open an Apple sheet after a
      // verified Lemon expiration. Only a sandbox receipt ever settled.
      const started=await previousMobileAttempt(db,owner);
      ok(await app.checkout(owner,'arm_handoff',{attempt:started.attempt,switchStartedAt:started.switchStartedAt}));
      const receipt='912200';
      app.store.issue(sandbox,receipt,started.accountToken,basic);
      assert.equal(ok(await app.checkout(owner,'verify',{reference:receipt,attempt:started.attempt})).mode,'test');
      const prior=await snapshot(db,owner);
      assert.equal(prior.account.provider,'apple');assert.equal(prior.account.external_subscription_id,null);
      assert.equal(prior.restaurant.lemon_subscription_id,null);
      const sql=fs.readdirSync('.').find(f=>f.startsWith('86_')&&f.endsWith('.sql'));
      await db.exec(fs.readFileSync(sql,'utf8'));
      assert.deepEqual(await snapshot(db,owner),prior);
      oldPortal=await app.portal(owner);
      const ownerEmail=attrs.user_email;
      attrs.user_email=neighbor.user+'@example.test';
      const wrongCustomer=await app.portal(owner);
      assert.ok(wrongCustomer.status>=400);assert.equal(wrongCustomer.body.url,undefined);
      attrs.user_email=ownerEmail;
      assert.deepEqual(await snapshot(db,owner),prior);
    }
    assert.equal(ok(await app.webCheckout(owner)).url,checkoutURL);
    const repurchased=await settleWeb(owner);
    assert.equal(repurchased.restaurant.subscription_status,'active');
    assert.equal(ok(await app.portal(owner)).url,portalURL);
    assert.notEqual(repurchased.account.external_subscription_id,id);
    assert.equal((await db.query("select count(*)::int as n from v2_lemon_checkouts where restaurant_id=$1 and subscription_id=$2",[owner.restaurant,id])).rows[0].n,hadCheckout?1:0);
    assert.deepEqual(await snapshot(db,neighbor),untouched);
    if(oldPortal)assert.equal(ok(oldPortal).url,portalURL);
  }

  // A native subscriber can repurchase through its own store; the web endpoint must also enforce that ownership.
  for(const [index,[origin,destination]] of [
    ['apple','apple'],['google_play','google_play'],['apple','web'],['google_play','web']
  ].entries()){
    const owner=await addOwner(db);
    const reserve=(provider)=>app.checkout(owner,'prepare',{provider,firstPlayAttempt:true});
    const open=async(provider)=>{
      const p=ok(await reserve(provider));
      if(p.switchStartedAt) ok(await app.checkout(owner,'arm_handoff',{provider,...p}));
      return p;
    };
    const first=await open(origin);
    const id=String(997100+index*10);
    const from=async(provider,reference,offer,sku,originalId=reference)=>{
      if(provider==='apple') return app.store.issue(live,reference,offer.accountToken,sku,originalId);
      const data={subscriptionState:'SUBSCRIPTION_STATE_ACTIVE',startTime:new Date().toISOString(),
        externalAccountIdentifiers:{obfuscatedExternalAccountId:offer.accountToken},
        acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
        lineItems:[{productId:sku,offerDetails:{basePlanId:'monthly'},expiryTime:new Date(Date.now()+86400000).toISOString(),
          autoRenewingPlan:{autoRenewEnabled:true}}]};
      app.playPurchases.set(reference,data);return data;
    };
    const current=await from(origin,id,first,origin==='apple'?basic:'unomesa_basic');
    ok(await app.checkout(owner,'verify',{provider:origin,reference:id,attempt:first.attempt}));
    assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'active');
    if(origin==='apple'){
      current.renew=0;
      ok(await notify(app,live,id));
      assert.ok((await app.webCheckout(owner)).status>=400,'a cancelled but paid Apple term still blocks web checkout');
      current.status=apple.Status.EXPIRED;current.until=Date.now()-60000;
      ok(await notify(app,live,id));
    }else{
      current.subscriptionState='SUBSCRIPTION_STATE_CANCELED';
      current.lineItems[0].autoRenewingPlan.autoRenewEnabled=false;
      ok(await app.refresh(owner));
      assert.ok((await app.webCheckout(owner)).status>=400,'a cancelled but paid Play term still blocks web checkout');
      current.subscriptionState='SUBSCRIPTION_STATE_EXPIRED';
      current.lineItems[0].expiryTime=new Date(Date.now()-60000).toISOString();
      ok(await app.refresh(owner));
    }
    assert.equal((await snapshot(db,owner)).restaurant.subscription_status,'cancelled');
    if(destination==='web'){
      const count=webRequests.length,snap=await snapshot(db,owner);
      const other=await app.webCheckout(owner);
      assert.equal(other.status,409);
      assert.equal(webRequests.length,count);
      assert.deepEqual(await snapshot(db,owner),snap);
    }else{
      const next=await open(origin);
      const nextId=String(Number(id)+1);
      await from(origin,nextId,next,origin==='apple'?'com.unomesa.intermediate.month':'unomesa_intermediate',id);
      if(origin==='apple') app.store.reportLatest(live,nextId);
      const resumed=ok(await app.checkout(owner,'verify',{provider:origin,reference:nextId,attempt:next.attempt}));
      assert.equal(resumed.verified,true);
      const reactivated=await snapshot(db,owner);
      assert.equal(reactivated.restaurant.subscription_status,'active');
      assert.equal(reactivated.restaurant.plan_code,'intermediate');
      assert.equal(reactivated.account.provider,origin);
      if(origin==='apple')assert.equal(reactivated.account.external_subscription_id,id);
    }
    assert.deepEqual(await snapshot(db,neighbor),untouched);
  }

  // A first Lemon contract can end before its checkout URL or the original
  // ten-day trial expires. Only the proven retired checkout may be ignored.
  const early=await addOwner(db);
  await db.query("select set_config('test.uid',$1,false)",[early.user]);
  ok(await app.webCheckout(early));
  const paid=await settleWeb(early);
  const subscription=subscriptions.get(paid.account.external_subscription_id);
  const trialEnd=paid.restaurant.trial_ends_at.toISOString();
  assert.ok(Date.parse(trialEnd)>Date.now());
  subscription.status='expired';subscription.cancelled=true;
  subscription.ends_at=new Date(Date.now()-2000).toISOString();subscription.updated_at=new Date().toISOString();
  assert.equal(ok(await app.refresh(early)).can_checkout,true);
  async function currentAccess() {
    return (await db.query('select v2_account_billing($1) as account',[early.restaurant])).rows[0].account;
  }
  const ended=await currentAccess();
  assert.equal(ended.can_write,false);
  assert.equal(ended.branch_can_read,true);
  assert.equal(Date.parse(ended.trial_ends_at),Date.parse(trialEnd));
  await db.query('begin');
  try {
    await db.query("insert into v2_lemon_checkouts(restaurant_id,owner_id,expires_at) values($1,$2,now()+interval '4 minutes')",[early.restaurant,early.user]);
    assert.equal((await db.query('select v2_billing_source($1) as source',[early.restaurant])).rows[0].source.can_switch_provider,false);
  } finally {await db.query('rollback');}
  assert.equal((await app.checkout(early,'prepare',{appleOwnershipHints:true})).status,409);
  assert.equal((await currentAccess()).can_write,false);
  assert.equal(ok(await app.webCheckout(early)).url,checkoutURL);
  const paidAgain=await settleWeb(early);
  assert.equal(paidAgain.account.provider,'lemon_squeezy');
  assert.notEqual(paidAgain.account.external_subscription_id,paid.account.external_subscription_id);

});

test('SQL 84 protects an unbound first Apple sheet after a lost response or deferred approval in either store environment',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await install(db);
 for(const name of ['77_FIN_PRUEBA_TRAS_COMPRA_MOVIL.sql','78_CAMBIO_DE_PLATAFORMA_AL_VENCER.sql','79_PRIMER_INTENTO_GOOGLE_PLAY.sql','80_RECUPERAR_INTENTO_APPLE.sql','81_PAGO_PENDIENTE_GOOGLE_PLAY.sql','82_AVISO_COBRO_APPLE_POSTERIOR.sql']){
  await db.exec(fs.readFileSync(name,'utf8'));
 }
 await db.exec('alter table v2_lemon_checkouts add column owner_id uuid');
 const sql=fs.readFileSync('84_CICLO_DE_SUSCRIPCIONES.sql','utf8');
 const app=fixture(db),other=await addOwner(db), baseline=await snapshot(db,other);
 const prepare=(owner,extra={})=>app.checkout(owner,'prepare',{firstAppleSheet:true,...extra});
 const change=async(owner,what,attempt)=>ok(await app.checkout(owner,what+'_first_apple',{attempt})).changed;
 const row=async owner=>(await db.query('select * from v2_apple_checkout_intents where restaurant_id=$1',[owner.restaurant])).rows[0];
 assert.equal((await prepare(other)).body.code,'STORE_APPLE_FIRST_SETUP'); // Before 84, the guarded path cannot open StoreKit.
 await db.exec(sql);
 for(const role of ['anon','authenticated']){
  for(const signature of ['v2_apple_first_sheet(uuid,uuid,uuid,uuid,text,text)','v2_apple_settle_first_sheet(uuid,uuid,uuid,text,timestamptz)']){
   assert.equal((await db.query('select has_function_privilege($1,$2,\'execute\') as can',[role,signature])).rows[0].can,false);
  }
 }
 for(const environment of [live,apple.Environment.SANDBOX]){
  const owner=await addOwner(db), pre=ok(await prepare(owner)), actual=ok(await prepare(owner));
  assert.equal(pre.accountToken,actual.accountToken);
  assert.equal(await change(owner,'arm',pre.attempt),false); // concurrent prepares cannot both open sheets
  assert.equal(await change(owner,'arm',actual.attempt),true);
  assert.equal(await change(other,'pending',actual.attempt),false);
  assert.equal(await change(owner,'arm',actual.attempt),false);
  const armed=await row(owner);assert.equal(armed.first_sheet_state,'armed');
  assert.equal(ok(await prepare(owner)).restoreFirstApple,true); // dropped native response
  assert.equal(await change(owner,'pending',actual.attempt),true);
  assert.equal(await change(owner,'pending',actual.attempt),true); // idempotent
  assert.equal(await change(owner,'cancel',actual.attempt),false); // definitely pending cannot be discarded
  assert.ok((await app.checkout(owner,'release_intent',{attempt:actual.attempt})).status>=400);
  assert.ok((await app.checkout(owner,'prepare')).status>=400); // older server path cannot replace this sheet
  const pending=await row(owner);await db.exec(sql);assert.deepEqual(await row(owner),pending); // repeat migration on active state
  assert.ok(new Date(pending.expires_at).getUTCFullYear()>9000);
  const declined=await app.checkout(owner,'prepare',{provider:'google_play',firstPlayAttempt:true});
  assert.equal(declined.body.code,'STORE_APPLE_FIRST_PENDING');
  const id=environment===live?'76421001':'76421002';
  const stale=app.store.issue(environment,id+'0',actual.accountToken,basic);
  stale.started=new Date(armed.first_sheet_started_at).getTime()-1;
  stale.until=stale.started;stale.status=apple.Status.EXPIRED;stale.renew=0;
  await notify(app,environment,id+'0');assert.equal((await row(owner)).first_sheet_state,'pending');
  const foreign=app.store.issue(environment,id+'1',randomUUID(),basic);foreign.started=Date.now();
  assert.ok((await app.checkout(owner,'verify',{reference:id+'1'})).status>=400);
  assert.equal((await row(owner)).first_sheet_state,'pending');
  const tx=app.store.issue(environment,id,actual.accountToken,basic);
  if(environment===apple.Environment.SANDBOX){
   await db.exec(`create function test_hold_unavailable() returns trigger language plpgsql as $$begin raise exception 'fixture error'; end$$;
    create trigger test_hold_unavailable before update on v2_apple_checkout_intents for each row
    when (old.first_sheet_state='pending' and new.first_sheet_state is null) execute function test_hold_unavailable();`);
  }
  assert.equal(ok(await notify(app,environment,id)).status,'active'); // original device never returns
  if(environment===apple.Environment.SANDBOX){
   assert.equal((await row(owner)).first_sheet_state,'pending'); // verified access is durable even when settlement has to retry
   await db.exec('drop trigger test_hold_unavailable on v2_apple_checkout_intents');
  }
  const again=ok(await app.checkout(owner,'verify',{reference:id}));
  assert.equal((await row(owner)).first_sheet_state,null);
  assert.equal(again.status,'active');assert.equal(again.mode,environment===live?'live':'test');
  if(environment===live){
   tx.status=apple.Status.REVOKED;tx.renew=0;tx.revocationDate=Date.now();
   const revoked=ok(await app.refresh(owner));assert.equal(revoked.status,'cancelled');assert.equal(revoked.can_checkout,true);
   assert.equal((await app.checkout(owner,'prepare',{provider:'google_play',firstPlayAttempt:true})).status,409);
  }else assert.equal((await snapshot(db,owner)).account,null);
 }
 const cancelOwner=await addOwner(db),cancel=ok(await prepare(cancelOwner));
 assert.ok(await change(cancelOwner,'arm',cancel.attempt));
 assert.ok(await change(cancelOwner,'cancel',cancel.attempt));
 const retry=ok(await prepare(cancelOwner));assert.equal(retry.firstAppleSheet,true);assert.notEqual(retry.attempt,cancel.attempt);
 assert.ok(await change(cancelOwner,'arm',retry.attempt));assert.equal(await change(cancelOwner,'cancel',cancel.attempt),false);
 assert.ok(await change(cancelOwner,'cancel',retry.attempt));
 assert.ok(ok(await app.checkout(cancelOwner,'prepare',{provider:'google_play',firstPlayAttempt:true})).attempt);
 assert.deepEqual(await snapshot(db,other),baseline);
});

test('first Apple sheet recovers only the same uncharged attempt; a late charge alerts without replacing Play',async t=>{
 const db=new PGlite();t.after(()=>db.close());await install(db);
 for(const file of fs.readdirSync('.').filter(f=>/^(77|78|79|80|81|82)_.*\.sql$/.test(f)).sort())
  await db.exec(fs.readFileSync(file,'utf8'));
 await db.exec('alter table v2_lemon_checkouts add column owner_id uuid');
 await db.exec(fs.readFileSync('84_CICLO_DE_SUSCRIPCIONES.sql','utf8'));
 const app=fixture(db),other=await addOwner(db),otherBefore=await snapshot(db,other);
 const q=(sql,args=[])=>db.query(sql,args);
 const scalar=async(sql,args)=>Object.values((await q(sql,args)).rows[0])[0];
 const open=async owner=>{
  const result=ok(await app.checkout(owner,'prepare',{firstAppleSheet:true}));
  assert.equal(ok(await app.checkout(owner,'arm_first_apple',{attempt:result.attempt})).changed,true);
  return result;
 };
 const action=(owner,name,params={})=>app.checkout(owner,name,{firstAppleSheet:true,...params});
 const discharge=challenge=>({challenge,confirmedNoPayment:true,evidence:'owner_checked_history',confirmedHistoryChecked:true,references:[]});
 const owner=await addOwner(db),pre=await open(owner);
 const one=ok(await action(owner,'inspect_handoff')),two=ok(await action(owner,'inspect_handoff'));
 assert.notEqual(one.challenge,two.challenge);
 assert.ok((await action(owner,'abandon_handoff',discharge(one.challenge))).status>=400);
 assert.ok((await action(other,'abandon_handoff',discharge(two.challenge))).status>=400);
 assert.equal(ok(await action(owner,'abandon_handoff',discharge(two.challenge))).released,true);
 assert.equal(ok(await action(owner,'abandon_handoff',discharge(two.challenge))).released,true);
 // A legacy first Google purchase has no handoff epoch.
 const play=ok(await app.checkout(owner,'prepare',{provider:'google_play'}));assert.equal(play.switchStartedAt,undefined);
 const ref='pk1029';app.playPurchases.set(ref,{subscriptionState:'SUBSCRIPTION_STATE_ACTIVE',startTime:new Date().toISOString(),
  externalAccountIdentifiers:{obfuscatedExternalAccountId:play.accountToken},acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
  lineItems:[{productId:'unomesa_basic',expiryTime:new Date(Date.now()+86400000).toISOString(),offerDetails:{basePlanId:'monthly'},autoRenewingPlan:{autoRenewEnabled:true}}]});
 assert.equal(ok(await app.checkout(owner,'verify',{provider:'google_play',reference:ref})).status,'active');
 const paid=await snapshot(db,owner);assert.equal(paid.account.switch_started_at,null);assert.equal(paid.account.provider,'google_play');
 const first=app.store.issue(live,'790001',pre.accountToken,basic);first.started=Date.now();
 const late=async()=>ok(await notify(app,live,'790001'));
 assert.equal((await late()).reason,'late_apple_charge_recorded');assert.equal((await late()).reason,'late_apple_charge_recorded');
 assert.equal(await scalar('select count(*)::int from v2_apple_late_charges where restaurant_id=$1',[owner.restaurant]),1);
 await q("select set_config('test.uid',$1,false)",[owner.user]);
 assert.equal((await scalar('select v2_billing_source($1)',[owner.restaurant])).late_apple_charge,true);
 first.status=apple.Status.EXPIRED;first.renew=0;first.until=Date.now()-1000;first.started=Date.now()-6000;
 assert.equal((await late()).reason,'late_apple_charge_recorded');
 assert.equal((await scalar('select v2_billing_source($1)',[owner.restaurant])).late_apple_charge,undefined);
 assert.deepEqual(await snapshot(db,owner),paid);
 const pending=await addOwner(db), pp=await open(pending);
 const frozen=ok(await action(pending,'inspect_handoff'));
 assert.equal(ok(await app.checkout(pending,'pending_first_apple',{attempt:pp.attempt})).changed,true);
 assert.equal((await action(pending,'abandon_handoff',discharge(frozen.challenge))).body.code,'STORE_PENDING');
 assert.equal((await action(pending,'inspect_handoff')).body.code,'STORE_PENDING');
 const name='v2_apple_support_resolve_denied_first_sheet';
 const signature=name+'(uuid,uuid,uuid,uuid,uuid,text,timestamptz,text,text,text,text,timestamptz,boolean)';
 for(const role of ['anon','authenticated'])assert.equal(await scalar('select has_function_privilege($1,$2,\'execute\')',[role,signature]),false);
 const lease=(await scalar('select v2_billing_acquire($1)',[pending.restaurant])).lease_token;
 const started=await scalar('select first_sheet_started_at from v2_apple_checkout_intents where restaurant_id=$1',[pending.restaurant]);
 const params=[pending.restaurant,pending.user,lease,pp.attempt,pp.accountToken,basic,started,'Production','denied','CASE-1234','qa-operator',new Date(),true];
 const sql='select '+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+')';
 for(const [index,bad] of [[2,randomUUID()],[3,randomUUID()],[8,'unknown'],[9,''],[12,false]]){
  const args=[...params];args[index]=bad;await assert.rejects(q(sql,args));
 }
 assert.equal((await scalar(sql,params)).released,true);
 const audit=await scalar('select checkout_snapshot from v2_apple_checkout_abandonments where restaurant_id=$1 and completed_at is not null',[pending.restaurant]);
 assert.equal(audit.support.appleCase,'CASE-1234');assert.equal(audit.support.verifiedBy,'qa-operator');
 await q('update v2_billing_state set lease_token=null,lease_until=null where restaurant_id=$1 and lease_token=$2',[pending.restaurant,lease]);
 assert.ok(ok(await app.checkout(pending,'prepare',{provider:'google_play',firstPlayAttempt:true})).accountToken);
 assert.deepEqual(await snapshot(db,other),otherBefore);
});

test('resumed Apple checkout grants only the confirmed TestFlight session despite an older unanswered Apple sheet',async t=>{
  const {db,owner,neighbor,anotherDevice,app,as,checkout,access,addClient,neighborBefore}=await expiredWebRestaurant(t);
  await db.exec(fs.readFileSync('84_CICLO_DE_SUSCRIPCIONES.sql','utf8'));
  const open=async()=>{
    const prepared=await previousMobileAttempt(db,owner);
    ok(await checkout(owner,'arm_handoff',{attempt:prepared.attempt,switchStartedAt:prepared.switchStartedAt}));
    return prepared;
  };
  const lost=await open();
  const retried=await open();
  assert.notEqual(lost.attempt,retried.attempt);assert.equal(lost.switchStartedAt,retried.switchStartedAt);
  const reference='781350';app.store.issue(sandbox,reference,retried.accountToken,basic);
  const deviceProof=app.store.deviceProof(sandbox,reference);
  const confirmed=ok(await checkout(owner,'verify',{reference,deviceProof,attempt:retried.attempt}));
  assert.equal(confirmed.mode,'test');assert.equal(confirmed.status,'active');
  assert.equal(confirmed.sandboxAccessPending,true);
  assert.equal((await access(owner)).can_write,false);
  const source=()=>as(owner,async()=>(await db.query('select v2_billing_source($1) as value',[owner.restaurant])).rows[0].value);
  const pending=await source();
  assert.equal(pending.can_switch_provider,false);
  const stateBefore=await snapshot(db,owner);
  const attempts=async()=> (await db.query('select * from v2_mobile_handoff_attempts where restaurant_id=$1 order by opened_at',[owner.restaurant])).rows;
  const held=await attempts();
  assert.equal(held.length,2);assert.equal(held[0].resolved_at,null);assert.ok(held[1].resolved_at);
  const migration=fs.readFileSync('85_ACCESO_TESTFLIGHT_TRAS_REINTENTO_APPLE.sql','utf8');
  await db.exec(migration);await db.exec(migration);
  assert.deepEqual(await snapshot(db,owner),stateBefore);
  assert.equal((await access(owner)).can_write,false);
  const restored=ok(await checkout(owner,'verify',{reference,deviceProof}));
  assert.ok(Date.parse(restored.sandboxAccessUntil)>Date.now(),JSON.stringify(restored));
  const active=await access(owner);
  assert.equal(active.can_write,true);assert.equal(active.sandbox_session,true);assert.equal(active.plan_code,'basic');
  assert.equal((await addClient(owner,owner.restaurant)).rows.length,1);
  assert.equal((await access(anotherDevice)).can_write,false);
  assert.equal(await access(neighbor),null);
  await assert.rejects(addClient(neighbor,owner.restaurant),/suscrip|row-level/i);
  assert.deepEqual(await attempts(),held);
  assert.deepEqual(await source(),pending);
  assert.deepEqual(await snapshot(db,neighbor),neighborBefore);
  assert.equal((await db.query("select count(*)::int n from v2_store_purchases where restaurant_id=$1 and mode='live'",[owner.restaurant])).rows[0].n,0);
});

test('restoring original management keeps an older sandbox session separate from the previous live Lemon contract',async t=>{
  const {db,owner,neighbor,app,as,checkout,access,receipt,sku}=await expiredWebRestaurant(t);
  const installNumber=async n=>db.exec(fs.readFileSync(fs.readdirSync('.').find(f=>f.startsWith(n+'_')&&f.endsWith('.sql')),'utf8'));
  await installNumber(84);await installNumber(85);
  const legacy=await previousMobileAttempt(db,owner);
  ok(await checkout(owner,'arm_handoff',{attempt:legacy.attempt,switchStartedAt:legacy.switchStartedAt}));
  app.store.issue(sandbox,receipt,legacy.accountToken,sku);
  const result=ok(await checkout(owner,'verify',{reference:receipt,attempt:legacy.attempt,deviceProof:app.store.deviceProof(sandbox,receipt)}));
  assert.equal(result.mode,'test');assert.ok(result.sandboxAccessUntil);
  const previous=await snapshot(db,owner),sandboxAccount=await shadow(db,owner),neighbors=await snapshot(db,neighbor);
  assert.equal(previous.account.provider,'apple');assert.equal(previous.account.external_subscription_id,null);
  const remaining=(await db.query('select count(*)::int as n from v2_mobile_handoff_attempts where restaurant_id=$1 and armed_at is not null and resolved_at is null',[owner.restaurant])).rows[0].n;
  assert.equal(remaining,0);
  await installNumber(86);await installNumber(86);
  const source=(await as(owner,()=>db.query('select v2_billing_source($1) as result',[owner.restaurant]))).rows[0].result;
  assert.equal(source.management_provider,'lemon_squeezy');assert.equal(source.can_switch_provider,false);
  assert.equal(source.has_apple_sandbox_purchase,true);
  assert.equal((await access(owner)).sandbox_session,true);
  assert.deepEqual(await snapshot(db,owner),previous);assert.deepEqual(await shadow(db,owner),sandboxAccount);
  const next=await checkout(owner,'prepare',{provider:'google_play',firstPlayAttempt:true,plan:'basic',cycle:'month',branches:1});
  assert.equal(next.status,409,JSON.stringify(next.body));assert.deepEqual(await snapshot(db,owner),previous);
  assert.deepEqual(await snapshot(db,neighbor),neighbors);
});

test('an Apple first sheet safely cancelled without a purchase does not permanently assign a trial restaurant to Apple',async t=>{
  const {db,neighbor,checkout,as}=await expiredWebRestaurant(t);
  for(const n of [84,85,86])await db.exec(fs.readFileSync(fs.readdirSync('.').find(f=>f.startsWith(n+'_')&&f.endsWith('.sql')),'utf8'));
  const source=()=>as(neighbor,async()=>(await db.query('select v2_billing_source($1) as result',[neighbor.restaurant])).rows[0].result);
  const prepare=provider=>checkout(neighbor,'prepare',{provider,plan:'basic',cycle:'month',branches:1,firstAppleSheet:true,firstPlayAttempt:true});
  const pending=ok(await prepare('apple'));
  assert.ok(ok(await checkout(neighbor,'arm_first_apple',{attempt:pending.attempt})).changed);
  assert.equal((await prepare('google_play')).status,409);
  assert.ok(ok(await checkout(neighbor,'cancel_first_apple',{attempt:pending.attempt})).changed);
  assert.equal((await source()).management_provider,null);
  assert.ok(ok(await prepare('google_play')).attempt);
});

test('an unarmed legacy store checkout cannot open against the restaurant’s verified original provider',async t=>{
  const {db,owner,checkout}=await expiredWebRestaurant(t);
  const installNumber=async n=>db.exec(fs.readFileSync(fs.readdirSync('.').find(f=>f.startsWith(n+'_')&&f.endsWith('.sql')),'utf8'));
  await installNumber(84);
  await installNumber(85);
  const held=await previousMobileAttempt(db,owner);
  await installNumber(86);
  const route={attempt:held.attempt,switchStartedAt:held.switchStartedAt};
  const denied=await checkout(owner,'arm_handoff',route);
  assert.equal(denied.status,409,JSON.stringify(denied.body));
  assert.equal(denied.body.code,'STORE_OTHER_PROVIDER');
  const {rows:[attempt]}=await db.query('select armed_at,resolved_at from v2_mobile_handoff_attempts where attempt=$1',[held.attempt]);
  assert.equal(attempt.armed_at,null);
  assert.equal(attempt.resolved_at,null);
  assert.equal(ok(await checkout(owner,'release_handoff',route)).released,true);
});

test('original provider migration is data-neutral on replay and rejects an older worker attempting to retire an expired paid account',async t=>{
  const {db,owner,neighbor,as}=await expiredWebRestaurant(t);
  const readMigration=n=>fs.readFileSync(fs.readdirSync('.').find(file=>file.startsWith(n+'_')&&file.endsWith('.sql')),'utf8');
  await db.exec(readMigration(84));
  await assert.rejects(db.exec(readMigration(86)),/hasta SQL 85/);
  await db.exec('rollback');
  await db.exec(readMigration(85));
  const tableNames=(await db.query("select tablename from pg_tables where schemaname in ('public') and tablename like 'v2_%' order by tablename")).rows;
  async function allRows(){
    const data={};
    for(const {tablename} of tableNames){
      data[tablename]=(await db.query('select to_jsonb(t)::text as row from '+identifier(tablename)+' t order by 1')).rows;
    }
    return data;
  }
  const baseline=await allRows();
  for(let i=0;i<2;i++){await db.exec(readMigration(86));assert.deepEqual(await allRows(),baseline);}
  const acl=await db.query("select role,has_function_privilege(role,'v2_management_provider(uuid)','execute') as management,has_function_privilege(role,'v2_billing_source_before_origin_86(uuid)','execute') as internal from unnest(array['service_role','anon','authenticated']) u(role)");
  assert.deepEqual(acl.rows.map(x=>[x.management,x.internal]),[[true,false],[false,false],[false,false]]);
  const project=(person,restaurant)=>as(person,async()=>(await db.query('select v2_billing_source($1) as s',[restaurant])).rows[0].s);
  assert.equal((await project(owner,owner.restaurant)).management_provider,'lemon_squeezy');
  await assert.rejects(project(neighbor,owner.restaurant),/access|auth|membership/i);
  const lease=(await db.query('select v2_billing_acquire($1) as l',[owner.restaurant])).rows[0].l.lease_token;
  for(const store of ['apple','google_play']){
    await assert.rejects(db.query("select v2_billing_switch_mobile($1,$2,$3,'lemon_squeezy','live','49001',$4,'live',$5)",
      [owner.restaurant,owner.user,lease,store,randomUUID()]),/STORE_ORIGINAL_PROVIDER/);
  }
  assert.equal((await db.query('select count(*)::int as n from v2_billing_source_history where restaurant_id=$1',[owner.restaurant])).rows[0].n,0);
  assert.equal((await db.query('select external_subscription_id from v2_payment_accounts where restaurant_id=$1',[owner.restaurant])).rows[0].external_subscription_id,'49001');
  const cleanLease=(await db.query('select v2_billing_acquire($1) as l',[neighbor.restaurant])).rows[0].l.lease_token;
  const attempt=randomUUID();
  await db.query('select v2_apple_open_intent($1,$2,$3,$4)',[neighbor.restaurant,neighbor.user,cleanLease,attempt]);
  await db.query('select v2_apple_release_intent($1,$2,$3,$4)',[neighbor.restaurant,neighbor.user,cleanLease,attempt]);
  assert.equal((await project(neighbor,neighbor.restaurant)).management_provider,null);
});

test('an expired Sandbox receipt from a previous restaurant cannot settle an armed first sheet; the newly signed purchase can',async t=>{
  const {db,app,checkout,neighbor:buyer,access}=await expiredWebRestaurant(t);
  for(const n of [84,85,86])await db.exec(fs.readFileSync(fs.readdirSync('.').find(f=>f.startsWith(n+'_')&&f.endsWith('.sql')),'utf8'));
  const previous=await addOwner(db);
  const start=async who=>{
    const offer=ok(await checkout(who,'prepare',{firstAppleSheet:true,plan:'basic',cycle:'month',branches:1}));
    assert.equal(ok(await checkout(who,'arm_first_apple',{attempt:offer.attempt})).changed,true);
    return offer;
  };
  const first=await start(previous);
  const old='781351',fresh='781352';
  const prior=app.store.issue(sandbox,old,first.accountToken,basic);
  const verify=(who,ref,attempt)=>checkout(who,'verify',{reference:ref,attempt,deviceProof:app.store.deviceProof(sandbox,ref)});
  assert.equal(ok(await verify(previous,old,first.attempt)).status,'active');
  prior.started=Date.now()-86400000;prior.until=Date.now()-60000;prior.renew=0;prior.status=apple.Status.EXPIRED;
  assert.equal(ok(await verify(previous,old)).can_checkout,true);
  const former=await shadow(db,previous);
  const second=await start(buyer);
  const getSheet=async()=>(await db.query('select first_sheet_state from v2_apple_checkout_intents where restaurant_id=$1',[buyer.restaurant])).rows[0].first_sheet_state;
  const rejected=await verify(buyer,old,second.attempt);assert.equal(rejected.status,409);
  const history=ok(await checkout(buyer,'status',{reference:old}));
  assert.equal(history.verified,false);assert.equal(history.reason,'unrelated_ended_sandbox_history');assert.equal(history.finishReference,undefined);
  assert.equal(await getSheet(),'armed');assert.equal(await shadow(db,buyer),null);
  app.store.issue(sandbox,fresh,second.accountToken,basic);
  const result=ok(await verify(buyer,fresh,second.attempt));
  assert.equal(result.originalTransactionId,fresh);assert.ok(Date.parse(result.sandboxAccessUntil)>Date.now());
  assert.equal((await access(buyer,buyer.restaurant)).sandbox_session,true);assert.equal(await getSheet(),null);
  assert.equal((await shadow(db,buyer)).external_subscription_id,fresh);assert.deepEqual(await shadow(db,previous),former);
  assert.equal((await db.query("select count(*)::int n from v2_store_purchases where mode='live' and restaurant_id in ($1,$2)",[buyer.restaurant,previous.restaurant])).rows[0].n,0);
});

test('SQL 87 restores retry after an interrupted Apple sheet while preserving pending approvals, paid merchants and late notifications',async t=>{
  const {db,app,owner:lemon,neighbor:play,as,checkout}=await expiredWebRestaurant(t);
  const installNumber=async n=>db.exec(fs.readFileSync(fs.readdirSync('.').find(f=>f.startsWith(n+'_')&&f.endsWith('.sql')),'utf8'));
  await db.exec(`alter table v2_lemon_checkouts add column id uuid default gen_random_uuid(),
    add column checkout_id text,add column checkout_url text,add column order_id text,
    add column variant_id text,add column plan_code text,add column billing_cycle text,add column branch_quantity integer`);
  await db.exec(fs.readFileSync('tests/fixtures/legacy-lemon-rpcs.sql','utf8'));
  for(const n of [84,85,86])await installNumber(n);
  const appleBuyer=await addOwner(db),waiting=await addOwner(db),existing=await addOwner(db),webBuyer=await addOwner(db);
  const open=async who=>{
    const offer=ok(await checkout(who,'prepare',{firstAppleSheet:true,plan:'basic',cycle:'month',branches:1}));
    assert.equal(ok(await checkout(who,'arm_first_apple',{attempt:offer.attempt})).changed,true);
    return offer;
  };
  const scope=who=>as(who,async()=>(await db.query('select v2_billing_source($1) as src',[who.restaurant])).rows[0].src);
  const sheet=async who=>(await db.query('select * from v2_apple_checkout_intents where restaurant_id=$1',[who.restaurant])).rows[0];
  const playOffer=await open(play),appleOffer=await open(appleBuyer),waitingOffer=await open(waiting),webOffer=await open(webBuyer);
  assert.ok(ok(await checkout(waiting,'pending_first_apple',{attempt:waitingOffer.attempt})).changed);
  await db.query(`update v2_apple_checkout_intents set first_sheet_started_at=now()-interval '16 minutes'
    where restaurant_id in ($1,$2,$3,$4)`,[play.restaurant,appleBuyer.restaurant,waiting.restaurant,webBuyer.restaurant]);
  assert.equal((await scope(play)).first_apple_state,'armed');
  const oldSheets=await Promise.all([play,appleBuyer,waiting,webBuyer].map(sheet));
  const savedLemon=await snapshot(db,lemon);
  const untouched=await snapshot(db,existing);
  for(let times=0;times<2;times++){
    await installNumber(87);
    assert.deepEqual(await Promise.all([play,appleBuyer,waiting,webBuyer].map(sheet)),oldSheets);
    assert.deepEqual(await snapshot(db,lemon),savedLemon);
    assert.deepEqual(await snapshot(db,existing),untouched);
    assert.equal((await db.query('select count(*)::int as n from v2_apple_checkout_abandonments')).rows[0].n,0);
  }
  assert.equal((await scope(play)).first_apple_state,undefined);
  assert.equal((await scope(waiting)).first_apple_state,'pending');
  assert.equal((await scope(waiting)).first_apple_retry_at,null);
  assert.equal((await scope(lemon)).management_provider,'lemon_squeezy');
  const preparePlay=who=>checkout(who,'prepare',{provider:'google_play',plan:'basic',cycle:'month',branches:1});
  assert.equal((await preparePlay(waiting)).status,409);
  const playCheckout=ok(await preparePlay(play));
  assert.equal(ok(await checkout(play,'pending_first_apple',{attempt:playOffer.attempt})).changed,false);
  assert.equal((await db.query("select evidence from v2_apple_checkout_abandonments where restaurant_id=$1",[play.restaurant])).rows[0].evidence,'checkout_timeout');
  const ref='pk-87';
  app.playPurchases.set(ref,{subscriptionState:'SUBSCRIPTION_STATE_ACTIVE',startTime:new Date().toISOString(),
    externalAccountIdentifiers:{obfuscatedExternalAccountId:playCheckout.accountToken},acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
    lineItems:[{productId:'unomesa_basic',expiryTime:new Date(Date.now()+86400000).toISOString(),offerDetails:{basePlanId:'monthly'},autoRenewingPlan:{autoRenewEnabled:true}}]});
  assert.equal(ok(await checkout(play,'verify',{provider:'google_play',reference:ref})).status,'active');
  const paid=await snapshot(db,play);
  const late='870011';app.store.issue(live,late,playOffer.accountToken,basic);
  assert.equal(ok(await notify(app,live,late)).reason,'late_apple_charge_recorded');
  assert.equal(ok(await notify(app,live,late)).reason,'late_apple_charge_recorded');
  assert.deepEqual(await snapshot(db,play),paid);
  const lateWeb='870013';app.store.issue(live,lateWeb,webOffer.accountToken,basic);
  const prepareWeb=async who=>{
    const lease=(await db.query('select v2_billing_acquire($1) as lock',[who.restaurant])).rows[0].lock.lease_token;
    try {
      return (await db.query(`select v2_lemon_prepare_checkout($1,$2,$3,'live',$4,$5,'42','91','basic','month',1,now()+interval '15 minutes') as ready`,
        [who.restaurant,who.user,lease,randomUUID(),who.user+'@example.test'])).rows[0].ready;
    } finally {
      await db.query('update v2_billing_state set lease_token=null,lease_until=null where restaurant_id=$1',[who.restaurant]);
    }
  };
  await assert.rejects(prepareWeb(waiting),/APPLE_CHECKOUT_PENDING/);
  assert.equal(await prepareWeb(webBuyer),true);
  assert.equal(ok(await notify(app,live,lateWeb)).reason,'late_apple_charge_recorded');
  assert.equal((await scope(webBuyer)).management_provider,'lemon_squeezy');
  assert.equal((await snapshot(db,webBuyer)).restaurant.subscription_status,'trialing');
  const oldSandbox='870014',prior=app.store.issue(sandbox,oldSandbox,webOffer.accountToken,basic);
  prior.started=Date.now()-86400000;prior.until=Date.now()-3600000;prior.renew=0;prior.status=apple.Status.EXPIRED;
  const history=ok(await checkout(appleBuyer,'status',{reference:oldSandbox,historicalAttempt:appleOffer.attempt}));
  assert.equal(history.priorToCheckout,true);assert.equal(history.verified,false);
  assert.equal((await sheet(appleBuyer)).first_sheet_state,'armed');
  assert.equal(ok(await checkout(waiting,'status',{reference:oldSandbox,historicalAttempt:waitingOffer.attempt})).priorToCheckout,undefined);
  const next=await open(appleBuyer);
  assert.notEqual(next.attempt,appleOffer.attempt);assert.equal(next.accountToken,appleOffer.accountToken);
  const current=await scope(appleBuyer);assert.equal(current.first_apple_state,'armed');
  assert.ok(Date.parse(current.first_apple_retry_at)>Date.now());
  assert.equal((await preparePlay(appleBuyer)).status,409);
  assert.equal(ok(await checkout(appleBuyer,'cancel_first_apple',{attempt:appleOffer.attempt})).changed,false);
  const fresh='870012';app.store.issue(sandbox,fresh,next.accountToken,basic);
  const recovered=ok(await checkout(appleBuyer,'verify',{reference:fresh,attempt:next.attempt,deviceProof:app.store.deviceProof(sandbox,fresh)}));
  assert.equal(recovered.originalTransactionId,fresh);assert.ok(Date.parse(recovered.sandboxAccessUntil)>Date.now());
  assert.equal((await sheet(appleBuyer)).first_sheet_state,null);
  assert.equal((await snapshot(db,appleBuyer)).account,null);
  assert.deepEqual(await snapshot(db,lemon),savedLemon);assert.deepEqual(await snapshot(db,existing),untouched);
});

test('TestFlight after a Sandbox history reset grants Basic to the same session despite the missing old original and preserves the commercial trial',async t=>{
  const {db,app,checkout,neighbor:buyer,access}=await expiredWebRestaurant(t);
  await db.exec(`alter table v2_lemon_checkouts add column id uuid default gen_random_uuid(),
    add column checkout_id text,add column checkout_url text,add column order_id text,
    add column variant_id text,add column plan_code text,add column billing_cycle text,add column branch_quantity integer`);
  await db.exec(fs.readFileSync('tests/fixtures/legacy-lemon-rpcs.sql','utf8'));
  for(const n of [84,85,86,87])await db.exec(fs.readFileSync(fs.readdirSync('.').find(f=>f.startsWith(n+'_')&&f.endsWith('.sql')),'utf8'));
  const start=async(plan,branches)=>{
    const offer=ok(await checkout(buyer,'prepare',{firstAppleSheet:true,plan,cycle:'month',branches}));
    assert.equal(ok(await checkout(buyer,'arm_first_apple',{attempt:offer.attempt})).changed,true);
    return offer;
  };
  const trial=async()=>(await db.query('select trial_ends_at,plan_code,subscription_status,access_status from v2_restaurants where id=$1',[buyer.restaurant])).rows[0];
  const before=await trial(),old='5553001',fresh='5553002';
  const verify=(id,offer)=>checkout(buyer,'verify',{reference:id,attempt:offer.attempt,deviceProof:app.store.deviceProof(sandbox,id)});
  const first=await start('advanced',4);
  app.store.issue(sandbox,old,first.accountToken,'com.unomesa.advanced.branches4.month');
  assert.equal(ok(await verify(old,first)).status,'active');
  // The last status still says active. Its signed period has since elapsed.
  await db.query("update v2_store_purchases set verified_until='2026-01-01T00:00:00Z' where restaurant_id=$1 and mode='test'",[buyer.restaurant]);
  await db.query("update v2_apple_sandbox_accounts set verified_until='2026-01-01T00:00:00Z' where restaurant_id=$1",[buyer.restaurant]);
  await db.query('delete from v2_apple_sandbox_session_access where restaurant_id=$1',[buyer.restaurant]);
  const missing=new apple.APIException(404,4040010,'Transaction id not found');
  app.store.failures.set(app.store.key(sandbox,old),missing);
  const second=await start('basic',1);
  app.store.issue(sandbox,fresh,second.accountToken,basic);
  app.store.failures.set(app.store.key(sandbox,fresh),missing);
  const result=ok(await verify(fresh,second));
  assert.equal(result.plan,'basic');assert.equal(result.mode,'test');
  assert.equal(result.originalTransactionId,fresh);assert.ok(Date.parse(result.sandboxAccessUntil)>Date.now());
  assert.equal((await access(buyer,buyer.restaurant)).sandbox_session,true);
  assert.equal((await shadow(db,buyer)).external_subscription_id,fresh);
  assert.equal((await db.query('select first_sheet_state from v2_apple_checkout_intents where restaurant_id=$1',[buyer.restaurant])).rows[0].first_sheet_state,null);
  assert.deepEqual(await trial(),before);
  assert.deepEqual((await db.query("select mode,external_id from v2_store_purchases where restaurant_id=$1 order by external_id",[buyer.restaurant])).rows,
    [{mode:'test',external_id:old},{mode:'test',external_id:fresh}]);
});
