const {test}=require('node:test');
const assert=require('node:assert/strict');
const {NextRequest,NextResponse}=require('next/server');
const {APIError,APIException}=require('@apple/app-store-server-library');
const load=require('./helpers/load-ts.cjs');
const {webcrypto}=require('node:crypto');
const {readFileSync}=require('node:fs');
const messages=load('lib/store-billing-message.ts');
const native=load('lib/store-native.ts',{'./store-billing-message':messages});
test('107: bounded Apple lookup retries cover the observed delay without retrying other errors',()=>{
 const retry=native.appleReceiptRetryDelay;
 assert.deepEqual([0,1,2,3,4,5].map(i=>retry('STORE_APPLE_LOOKUP',true,i,0)),[1000,3000,7000,12000,12000,null]);
 assert.equal(retry('STORE_APPLE_LOOKUP',false,0,0),null);
 assert.equal(retry('STORE_APPLE_LOOKUP',true,3,40000),null);
 for(const code of ['STORE_ACCOUNT_MISMATCH','STORE_RATE_LIMIT','STORE_APPLE_SERVICE_AUTH','STORE_PENDING','STORE_UNAVAILABLE'])assert.equal(retry(code,true,0,0),null);
 assert.equal(retry('STORE_APPLE_SYNC_PENDING',true,2,0),null);
 const panel=readFileSync('components/store-billing-panel.tsx','utf8');
 assert.match(panel,/receiptLogin\.key && receiptLogin\.key!==login/);
 assert.match(panel,/deviceSandboxEvidence\(extra\.reference,productHint\)/);
 assert.doesNotMatch(panel.slice(panel.indexOf('const started=Date.now(), receiptLogin'),panel.indexOf('if(savedItem)savedReceiptError')),/storeRequest\('purchase'/);
});
test('107: StoreKit evidence queries the exact receipt and product without any purchase command',async()=>{
 const window=new EventTarget(),calls=[];
 window.__unomesaStoreBilling='apple';window.__unomesaAppleDeviceProof=1;
 window.webkit={messageHandlers:{unomesa:{postMessage(msg){
  calls.push(msg);const event=new Event('unomesa:store-result');event.detail={requestId:msg.requestId,deviceProof:'fixture'};window.dispatchEvent(event);
 }}}};
 const api=load('lib/store-native.ts',{'./store-billing-message':messages},{window,crypto:webcrypto,setTimeout,clearTimeout});
 const result=await api.deviceSandboxEvidence('1234','com.unomesa.intermediate.month');
 assert.equal(result.deviceProof,'fixture');assert.equal(calls.length,1);assert.equal(calls[0].reference,'1234');
 assert.equal(calls[0].productId,'com.unomesa.intermediate.month');assert.equal(calls[0].action,'sandboxEvidence');
});
const worker=load('lib/store-reconcile-worker.ts',{}, {console:{warn(){}}});
async function scan({provider='apple',mode='test',ago=8,playFallback=false,oldUntil=-9,currentUntil=-1,currentID='new',status=404,code=APIError.TRANSACTION_ID_NOT_FOUND,fail=true,dbError=false}={}){
 const now=Date.now(),date=h=>new Date(now+h*3600000).toISOString(),writes=[];
 const row={provider,mode,restaurant_id:'fixture',external_id:'old',purchase_reference:'fixture-ref',checked_at:date(-ago),verified_until:date(oldUntil)};
 const admin={from(name){
  if(name==='v2_apple_sandbox_accounts')return {select(){return this},eq(k,v){assert.equal(k,'restaurant_id');assert.equal(v,'fixture');return this},
   async maybeSingle(){return {data:{external_subscription_id:currentID,verified_until:date(currentUntil)},error:dbError?{}:null}}};
  assert.equal(name,'v2_store_purchases');
  let cutoff,update;return {select(){return this},eq(){return this},or(){return this},lt(k,v){cutoff=v;return this},order(){return this},limit(){return this},update(v){update=v;return this},
   then(ok){if(update){writes.push(update);return ok({error:null})}return ok({data:row.checked_at<cutoff?[row]:[],error:null})}};
 }};
 const result=await worker.runStoreReconciliation(admin,[{provider,mode,playFallback}],async()=>{if(fail)throw new APIException(status,code)},now+5000);
 return {result,writes};
}
test('107: only a missing, elapsed and superseded Apple Sandbox ID is history, never a verified purchase',async()=>{
 const {result,writes}=await scan();assert.equal(result.historical,1);assert.equal(result.checked,0);assert.equal(result.failed,0);
 assert.deepEqual(Object.keys(writes[0]),['checked_at']);
 for(const config of [{mode:'live'},{oldUntil:1},{currentID:'old'},{currentUntil:-12},{status:401},{code:4040005},{dbError:true},{provider:'google_play',mode:'live'}]){
  const {result}=await scan(config);assert.equal(result.historical,0);assert.equal(result.failed,1);
 }
});
test('107: only Play live with missing notifications accelerates, failed checks still wait ten minutes',async()=>{
 const options={provider:'google_play',mode:'live',playFallback:true,ago:2,fail:false};
 assert.equal((await scan(options)).result.checked,1);
 for(const change of [{provider:'apple'},{mode:'test'},{playFallback:false},{ago:0.5}])assert.equal((await scan({...options,...change})).result.checked,0);
 const {writes}=await scan({...options,fail:true});assert(Math.abs(Date.parse(writes[0].checked_at)+worker.PLAY_FALLBACK_MS-Date.now()-600000)<2000);
});
function mail({minute=15,due=false,authFail=false,sendFail=false,changed=false,dbFail=false}={}){
 const seen=[], logs=[],now=Date.UTC(2026,11,7,19,minute),until=new Date(now+3600000).toISOString();
 const n={id:'fake',restaurant_id:'r',owner_id:'o',name:'Fixture',paid_until:until,email:'private@example.invalid'};
 let claimed=false;
 const transport={async verify(){seen.push('verify');if(authFail)throw Object.assign(new Error('private-credential'),{code:'EAUTH',responseCode:535})},
  async sendMail(){seen.push('send');if(sendFail)throw Object.assign(new Error(n.email),{code:'ETIMEDOUT'})},close(){seen.push('close')}};
 const admin={from(name){return {select(){return this},eq(){return this},gt(){return this},lte(){return this},async limit(){return {data:due?[{id:'r'}]:[],error:dbFail?{code:'42501'}:null}},
  async single(){return {data:{billing_cancel_at_period_end:true,billing_current_period_end:until,owner_id:changed?'different':'o',access_status:'active'}}},
  update({status}){assert.equal(name,'v2_expiry_notices');seen.push(status);return this}}},
  auth:{admin:{getUserById:async()=>({data:{user:{email:n.email}}})}},async rpc(fn){
   if(fn==='v2_expiry_notice_valid')return {data:true};
   assert.equal(fn,'v2_claim_expiry_notice');seen.push('claim');const data=claimed?null:n;claimed=true;return {data};
  }};
 const env={CRON_SECRET:'fixture',MRMAA_SMTP_USER:'user',MRMAA_SMTP_PASSWORD:'fixture',MRMAA_SMTP_HOST:'smtp.example.invalid',NEXT_PUBLIC_SUPABASE_URL:'https://db.example.invalid',SUPABASE_SECRET_KEY:'test'};
 const mod=load('app/api/billing/reminders/route.ts',{'next/server':{NextResponse},'@supabase/supabase-js':{createClient:()=>admin},
  '@/lib/smtp-credentials':load('lib/smtp-credentials.ts',{}, {process:{env}}),
  nodemailer:{default:{createTransport:()=>transport}},'@/lib/mail-brand':{brandMail:v=>v,mailSender:()=>n.email},'@/lib/site-origin':{siteOrigin:()=>'https://example.invalid'}},
  {process:{env},Date:class extends Date{static now(){return now}},console:{info:(...v)=>logs.push(v),error:(...v)=>logs.push(v)}});
 return {seen,logs,run:(authorized=true)=>mod.GET(new NextRequest('https://example.invalid/api/billing/reminders',{headers:authorized?{Authorization:'Bearer fixture'}:{}}))};
}
test('107: no mail for an empty queue and authenticated hourly health check without reserving notices',async()=>{
 const idle=mail();assert.equal((await idle.run(false)).status,401);assert.equal((await idle.run()).status,200);assert.deepEqual(idle.seen,[]);
 const health=mail({minute:0});assert.equal((await health.run()).status,200);assert.deepEqual(health.seen,['verify','close']);
 const bad=mail({minute:0,authFail:true});assert.equal((await bad.run()).status,503);assert.deepEqual(bad.seen,['verify','close']);
});
test('107: SMTP authentication failure claims nothing and logs a safe diagnostic',async()=>{
 const f=mail({due:true,authFail:true});assert.equal((await f.run()).status,503);assert.deepEqual(f.seen,['verify','close']);
 assert.match(JSON.stringify(f.logs),/UM-MAIL-SMTP_VERIFY.*EAUTH.*535/);assert.doesNotMatch(JSON.stringify(f.logs),/private/);
 const db=mail({dbFail:true});assert.equal((await db.run()).status,503);assert.deepEqual(db.seen,[]);assert.match(JSON.stringify(db.logs),/CANDIDATES.*42501/);
});
test('107: recheck owner, single delivery, no resend after ambiguous timeout',async()=>{
 const ok=mail({due:true});assert.equal((await ok.run()).status,200);assert.deepEqual(ok.seen,['verify','claim','send','sent','claim','close']);
 const skip=mail({due:true,changed:true});assert.equal((await skip.run()).status,200);assert(skip.seen.includes('skipped'));assert(!skip.seen.includes('send'));
 const fail=mail({due:true,sendFail:true});assert.equal((await fail.run()).status,503);assert.equal(fail.seen.filter(x=>x==='send').length,1);assert(fail.seen.includes('failed'));assert.doesNotMatch(JSON.stringify(fail.logs),/private/);
});
test('107: Pub/Sub requires both production settings, verified issuer, email and matching audience',async()=>{
 const {OAuth2Client}=require('google-auth-library');
 const {register}=require('tsx/cjs/api');
 const unregister=register();
 const {POST}=require('../app/api/billing/google-play/route.ts');
 const old=OAuth2Client.prototype.verifyIdToken,env=process.env;
 const keys=['GOOGLE_PLAY_PUSH_AUDIENCE','GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT'];
 const saved=keys.map(k=>env[k]);const audience='https://example.invalid/api/billing/google-play';
 const account='oidc@example.invalid', msg={packageName:'com.unomesa.android',testNotification:{}};
 let identity={iss:'accounts.google.com',email:account,email_verified:true};
 const request=async(token='Bearer synthetic')=>POST(new NextRequest(audience,{method:'POST',headers:{authorization:token,'content-type':'application/json'},
    body:JSON.stringify({message:{data:Buffer.from(JSON.stringify(msg)).toString('base64')}})}));
 try{
  OAuth2Client.prototype.verifyIdToken=async ({audience:aud})=>{
   if(aud!==audience)throw Error('audience rejected');
   return {getPayload:()=>identity};
  };
  for(const key of keys)delete env[key];
  assert.equal((await request()).status,503);
  env[keys[0]]=audience;
  assert.equal((await request()).status,503);
  env[keys[1]]=account;
  assert.equal((await request('')).status,401);
  assert.equal((await request()).status,200);
  identity.email='wrong@example.invalid';assert.equal((await request()).status,401);
  identity.email=account;identity.email_verified=false;assert.equal((await request()).status,401);
  identity.email_verified=true;identity.iss='wrong.invalid';assert.equal((await request()).status,401);
  identity.iss='accounts.google.com';env[keys[0]]='other';assert.notEqual((await request()).status,200);
  env[keys[0]]=audience;msg.packageName='other';assert.equal((await request()).status,400);
 }finally{
  OAuth2Client.prototype.verifyIdToken=old;
  keys.forEach((k,i)=>{if(saved[i]===undefined)delete env[k];else env[k]=saved[i]});
  unregister();
 }
});
