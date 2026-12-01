const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const apple = require('@apple/app-store-server-library');
const review = '22222222-2222-4222-8222-222222222222';
const regular = '33333333-3333-4333-8333-333333333333';
const token = '44444444-4444-4444-8444-444444444444';

function fixture(rid, boundMode) {
 const calls = [], writes = [];
 const env = {APPLE_BILLING_MODE:'live', APPLE_SANDBOX_RESTAURANT_IDS:review, APPLE_PRIVATE_KEY:'mock',
  APPLE_KEY_ID:'mock',APPLE_ISSUER_ID:'mock',APPLE_APP_ID:'101'};
 const state = {signedMode:apple.Environment.SANDBOX, txToken:token, current:'com.unomesa.advanced.month',
  next:'com.unomesa.basic.month', renew:1, status:apple.Status.ACTIVE, forged:false};
 class API {
  constructor(_k,_id,_issuer,bundle,environment){this.environment=environment; assert.equal(bundle,'com.unomesa.app');}
  async getTransactionInfo(id){calls.push(['lookup',this.environment,id]);assert.equal(id,'1234');return {signedTransactionInfo:'initial'};}
  async getAllSubscriptionStatuses(id){assert.equal(id,'1000');return {data:[{lastTransactions:[{originalTransactionId:id,
   signedTransactionInfo:'latest',signedRenewalInfo:'renewal',status:state.status}]}]};}
 }
 class Verifier {
  constructor(_roots,online,environment,bundle,appId){this.environment=environment;assert.equal(online,true);
   assert.equal(bundle,'com.unomesa.app');assert.equal(appId,environment===apple.Environment.PRODUCTION?101:undefined);}
  async verifyAndDecodeNotification(payload){
   calls.push(['notification',this.environment]);assert.equal(payload,'notice');
   if(state.forged)throw new apple.VerificationException(apple.VerificationStatus.INVALID_CERTIFICATE);
   if(this.environment!==state.signedMode)throw new apple.VerificationException(apple.VerificationStatus.INVALID_ENVIRONMENT);
   return {notificationType:'DID_CHANGE_RENEWAL_PREF',data:{signedTransactionInfo:'event'}};
  }
  async verifyAndDecodeTransaction(payload){
   assert.equal(this.environment,state.signedMode);calls.push(['transaction',payload]);
   return {originalTransactionId:payload==='event'?'1234':'1000',appAccountToken:state.txToken,productId:state.current,
    inAppOwnershipType:'PURCHASED',type:'Auto-Renewable Subscription',expiresDate:Date.now()+86400000};
  }
  async verifyAndDecodeRenewalInfo(){assert.equal(this.environment,state.signedMode);
   return {originalTransactionId:'1000',autoRenewStatus:state.renew,autoRenewProductId:state.next};}
 }
 const admin = {from(table){
  const filters={};const query={select(){return query},eq(key,val){filters[key]=val;return query},
   async single(){return this.maybeSingle()},async maybeSingle(){
    if(table==='v2_payment_accounts'){assert.equal(filters.restaurant_id,rid);return {data:{provider:'apple',mode:boundMode}};}
    assert.equal(table,'v2_store_identity');
    if(filters.account_token){assert.equal(filters.account_token,state.txToken);return {data:{restaurant_id:rid}};}
    assert.equal(filters.restaurant_id,rid);return {data:{account_token:token}};
   }};
  return query;
 },async rpc(name,args){writes.push({name,args});return {data:true};}};
 class BillingError extends Error {constructor(msg,status,code){super(msg);this.status=status;this.code=code;}}
 const stubs={'@apple/app-store-server-library':{...apple,AppStoreServerAPIClient:API,SignedDataVerifier:Verifier},
  './billing-server':{BillingError,acquireBilling:async()=>({lease_token:'lease'}),releaseBilling:async()=>{},serverClients:()=>({admin})},
  './server-scale':{readBoundedText:async()=>JSON.stringify({signedPayload:'notice'})},'./branch-server':{}};
 const cache=new Map();
 function load(name){const filename=path.resolve(name);if(cache.has(filename))return cache.get(filename);
  const exports={};cache.set(filename,exports);
  const js=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(js,{exports,require:id=>stubs[id]||(id.startsWith('.')?load(path.resolve(path.dirname(filename),id+'.ts')):require(id)),
   process:{env,cwd:process.cwd},Date,Buffer,URL,console});return exports;
 }
 const server=load('lib/store-billing-server.ts');
 return {calls,writes,state,env,async verify(){return server.reconcileStore(admin,rid,'apple','1234',true);},
  async notify(){return server.storeWebhook(new Request('https://www.unomesa.com/api/billing/apple'),'apple');}};
}
test('Apple sandbox notifications and authenticated verification keep scheduled downgrades pending until Apple changes the active product',async()=>{
 const f=fixture(review,'test');
 const response=await f.notify();assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.verified,true);assert.equal(body.plan,'advanced');assert.equal(body.scheduledProductId,'com.unomesa.basic.month');
 assert.deepEqual(f.calls.filter(c=>c[0]==='notification').map(c=>c[1]),[apple.Environment.PRODUCTION,apple.Environment.SANDBOX]);
 assert.deepEqual(f.calls.filter(c=>c[0]==='lookup').map(c=>c[1]),[apple.Environment.SANDBOX]);
 for(const write of f.writes.filter(w=>w.name==='v2_store_apply')){assert.equal(write.args.p_mode,'test');assert.equal(write.args.p_plan,'advanced');}
 f.state.current=f.state.next;const resolved=await f.verify();assert.equal(resolved.plan,'basic');assert.equal(resolved.scheduledProductId,undefined);
});
test('a live restaurant ignores signed sandbox notifications including a mistakenly allowlisted live account; no live API fallback',async()=>{
 for(const rid of [regular,review]){
  const f=fixture(rid,'live');const response=await f.notify();assert.equal(response.status,200);
  assert.equal((await response.json()).reason,'other_environment');assert.deepEqual(f.writes,[]);assert(!f.calls.some(c=>c[0]==='lookup'));
  f.state.signedMode=apple.Environment.PRODUCTION;const live=await f.verify();assert.equal(live.verified,true);
  assert.equal(f.writes.find(w=>w.name==='v2_store_apply').args.p_mode,'live');
 }
 const opposite=fixture(review,'test');opposite.state.signedMode=apple.Environment.PRODUCTION;
 assert.equal((await (await opposite.notify()).json()).reason,'other_environment');assert.deepEqual(opposite.writes,[]);
});
test('wrong restaurant token, forged notification and disabled review environment never apply entitlements',async()=>{
 const f=fixture(review,'test');f.state.txToken='other';
 await assert.rejects(f.verify(),e=>e.code==='STORE_ACCOUNT_MISMATCH');assert.deepEqual(f.writes,[]);
 f.state.forged=true;assert.equal((await f.notify()).status,503);assert.equal(f.calls.filter(c=>c[0]==='notification').length,1);assert.deepEqual(f.writes,[]);
 const removed=fixture(review,'test');delete removed.env.APPLE_SANDBOX_RESTAURANT_IDS;
 assert.equal((await removed.notify()).status,503);await assert.rejects(removed.verify());assert.deepEqual(removed.writes,[]);
});
