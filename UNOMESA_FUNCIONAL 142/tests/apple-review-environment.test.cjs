const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const apple = require('@apple/app-store-server-library');

const restaurant = '33333333-3333-4333-8333-333333333333';
const token = '44444444-4444-4444-8444-444444444444';
const external = '1000';
const purchase = '1234';

function fixture(boundMode=null) {
 const calls=[],writes=[];
 const env={APPLE_BILLING_MODE:'live',APPLE_BILLING_ENABLED:'true',APPLE_PRIVATE_KEY:'mock',
  APPLE_KEY_ID:'mock',APPLE_ISSUER_ID:'mock',APPLE_APP_ID:'101'};
 const state={boundProvider:'apple',applyError:null,signedMode:apple.Environment.SANDBOX,txToken:token,current:'com.unomesa.advanced.month',
  next:'com.unomesa.basic.month',renew:1,status:apple.Status.ACTIVE,forged:false,lookupError:null,statusError:null,
  initial:{},latest:{},renewal:{}};
 class API extends apple.AppStoreServerAPIClient {
  constructor(key,id,issuer,bundle,environment){super(key,id,issuer,bundle,environment);this.environment=environment;assert.equal(bundle,'com.unomesa.app');}
  createBearerToken(){return 'synthetic-test-token';}
  async makeFetchRequest(path,_query,method){
   assert.equal(method,'GET');assert.ok(path.startsWith('/inApps/v1/transactions/'));
   return state.httpLookup(this.environment,path.split('/').pop());
  }
  async getTransactionInfo(id){
   calls.push(['lookup',this.environment,id]);if(id==='8888' && state.previousFailure)throw state.previousFailure;
   assert.ok([purchase,external].includes(id));
   if(state.httpLookup)return super.getTransactionInfo(id);
   if(state.lookupError)throw state.lookupError;
   if(this.environment!==state.signedMode)throw new apple.APIException(404,apple.APIError.TRANSACTION_ID_NOT_FOUND);
   return {signedTransactionInfo:'initial-'+id};
  }
  async getAllSubscriptionStatuses(id){
   assert.equal(id,external);
   if(state.statusError)throw state.statusError;
   if(Object.hasOwn(state,'statusResponse'))return state.statusResponse;
   return {data:[{lastTransactions:[{originalTransactionId:id,signedTransactionInfo:'latest',signedRenewalInfo:'renewal',status:state.status}]}]};
  }
 }
 class Verifier {
  constructor(_roots,online,environment,bundle,appId){
   this.environment=environment;assert.equal(online,true);assert.equal(bundle,'com.unomesa.app');
   assert.equal(appId,environment===apple.Environment.PRODUCTION?101:undefined);
  }
  async verifyAndDecodeNotification(payload){
   calls.push(['notification',this.environment]);assert.equal(payload,'notice');
   if(state.forged)throw new apple.VerificationException(apple.VerificationStatus.INVALID_CERTIFICATE);
   if(this.environment!==state.signedMode)throw new apple.VerificationException(apple.VerificationStatus.INVALID_ENVIRONMENT);
   return {notificationType:'DID_CHANGE_RENEWAL_PREF',data:{environment:this.environment,signedTransactionInfo:'event'}};
  }
  async verifyAndDecodeTransaction(payload){
   assert.equal(this.environment,state.signedMode);calls.push(['transaction',payload]);
   if(state.forged)throw new apple.VerificationException(apple.VerificationStatus.INVALID_CERTIFICATE);
   const initial=payload.startsWith('initial-'),id=initial?payload.slice('initial-'.length):purchase;
   return {transactionId:id,originalTransactionId:external,environment:this.environment,appAccountToken:state.txToken,productId:state.current,
    inAppOwnershipType:'PURCHASED',type:'Auto-Renewable Subscription',purchaseDate:id===external?1000:2000,expiresDate:Date.now()+86400000,
    ...(initial?state.initial:state.latest),...state.transactions?.[payload]};
  }
  async verifyAndDecodeRenewalInfo(){
   assert.equal(this.environment,state.signedMode);
   return {originalTransactionId:external,environment:this.environment,autoRenewStatus:state.renew,autoRenewProductId:state.next,...state.renewal};
  }
 }
 const admin={from(table){
  const filters={};const query={select(){return query},eq(key,val){filters[key]=val;return query},in:async()=>({count:1}),
   async single(){return this.maybeSingle()},async maybeSingle(){
    if(table==='v2_payment_accounts'){
     assert.equal(filters.restaurant_id,restaurant);
     return {data:boundMode?{provider:state.boundProvider,mode:boundMode,...state.account}:null};
    }
    if(table==='v2_apple_sandbox_accounts'){
     assert.equal(filters.restaurant_id,restaurant);
     return {data:state.shadowOriginal ? {external_subscription_id:state.shadowOriginal,verified_until:state.shadowUntil} : null};
    }
    if(table==='v2_store_purchases'){
     const match=state.storedPurchase && Object.entries(filters).every(([key,value])=>state.storedPurchase[key]===value);
     return {data:match?state.storedPurchase:null};
    }
    if(table==='v2_restaurants'){assert.equal(filters.id,restaurant);return {data:{owner_id:'owner',...state.root}};}
    if(table==='v2_apple_checkout_intents'){
     const match=state.intent && Object.entries(filters).every(([key,value])=>state.intent[key]===value);
     return {data:match?state.intent:null};
    }
    assert.equal(table,'v2_store_identity');
    if(filters.account_token)return {data:filters.account_token===token ? {restaurant_id:restaurant} : state.identities?.[filters.account_token] || null};
    assert.equal(filters.restaurant_id,restaurant);return {data:{account_token:token}};
   }};
  return query;
 },async rpc(name,args){
  if(name==='v2_management_provider')return {data:state.managementProvider??(boundMode?state.boundProvider:null)};
  if(name==='v2_apple_apply'&&state.applyError)return {error:{message:state.applyError}};
  writes.push({name,args});
  if(name==='v2_billing_switch_mobile')return {data:{accountToken:token,switchStartedAt:state.account.switch_started_at}};
  return {data:name==='v2_apple_open_intent'?token:true};
 }};
 class BillingError extends Error {constructor(message,status,code){super(message);this.status=status;this.code=code;}}
 const stubs={'@apple/app-store-server-library':{...apple,AppStoreServerAPIClient:API,SignedDataVerifier:Verifier},
  './billing-server':{BillingError,requestBody:async req=>req.body,strictRateLimit:async()=>{},billingContext:async()=>({admin,client:{rpc:async()=>({data:false})},user:{id:'owner'},restaurant:{id:restaurant}}),acquireBilling:async()=>({lease_token:'lease'}),releaseBilling:async()=>{},serverClients:()=>({admin})},
  './server-scale':{readBoundedText:async()=>JSON.stringify({signedPayload:'notice'})},'./branch-server':{assertBranchDowngrade:async()=>{}}};
 const cache=new Map();
 function load(name){
  const filename=path.resolve(name);if(cache.has(filename))return cache.get(filename);
  const exports={};cache.set(filename,exports);
  const js=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(js,{exports,require:id=>stubs[id]||(id.startsWith('.')?load(path.resolve(path.dirname(filename),id+'.ts')):require(id)),
   process:{env,cwd:process.cwd},Date,Buffer,console});return exports;
 }
 const server=load('lib/store-billing-server.ts'),verification=load('lib/store-verification.ts');
 return {calls,writes,state,env,verification,
  submitVerify:(reference=purchase,attempt,resolveExpiredSandbox,deviceProof)=>server.storeAction({body:{restaurant_id:restaurant,provider:'apple',action:'verify',reference,attempt,resolveExpiredSandbox,deviceProof}}),
  status:()=>server.storeAction({body:{restaurant_id:restaurant,provider:'apple',action:'status',reference:purchase}}),
  background:(reference=external)=>server.reconcileStore(admin,restaurant,'apple',reference,false,boundMode),
  prepareHints:(appleOwnershipHints=true)=>server.storeAction({body:{restaurant_id:restaurant,provider:'apple',action:'prepare',appleOwnershipHints,plan:'basic',cycle:'month',branches:1}}),
  prepare:plan=>server.storeAction({body:{restaurant_id:restaurant,provider:'apple',action:'prepare',reference:purchase,plan,cycle:'month',branches:1}}),
  verify:()=>server.reconcileStore(admin,restaurant,'apple',purchase,true),notify:()=>server.storeWebhook({},'apple')};
}
const lookups=f=>f.calls.filter(item=>item[0]==='lookup').map(item=>item[1]);
const applications=f=>f.writes.filter(item=>item.name==='v2_apple_apply').map(item=>item.args);

test('unknown transaction for a brand-new owner retries in sandbox after Apple transaction-not-found',async()=>{
 const f=fixture(),checked=await f.verify();
 assert.equal(checked.verified,true);assert.equal(checked.plan,'advanced');
 assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION,apple.Environment.SANDBOX]);
 assert.equal(applications(f).length,1);assert.equal(applications(f)[0].p_mode,'test');
 assert.equal(applications(f)[0].p_account_token,token);assert.equal(applications(f)[0].p_restaurant,restaurant);
 assert.equal(f.writes.some(w=>w.name==='v2_store_apply'||w.name==='v2_branch_apply_capacity'),false);
});
test('a confirmed Apple purchase reports cancellation only for an explicit auto-renewal status',async()=>{
 for(const [renew,expected] of [[0,true],[1,false],[undefined,undefined],[2,undefined]]) {
  const f=fixture();f.state.renew=renew;
  const response=await f.submitVerify(),result=await response.json();
  assert.equal(response.status,200);assert.equal(result.status,'active');assert.equal(result.plan,'advanced');
  assert.equal(result.cancel_at_period_end,expected);
  assert.equal(applications(f).length,1);assert.equal(applications(f)[0].p_active,true);
 }
});
test('production confirmation for an account previously bound to sandbox applies only a verified live plan',async()=>{
 const f=fixture('test');f.state.signedMode=apple.Environment.PRODUCTION;
 const result=await f.verify();assert.equal(result.verified,true);
 assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION]);
 assert.equal(applications(f)[0].p_mode,'live');
});
test('sandbox notifications can report a scheduled downgrade without touching the customer’s live plan',async()=>{
 const f=fixture('live'),response=await f.notify(),body=await response.json();
 assert.equal(response.status,200);assert.equal(body.verified,true);assert.equal(body.plan,'advanced');
 assert.equal(body.scheduledProductId,'com.unomesa.basic.month');
 assert.deepEqual(f.calls.filter(c=>c[0]==='notification').map(c=>c[1]),[apple.Environment.PRODUCTION,apple.Environment.SANDBOX]);
 assert.deepEqual(lookups(f),[apple.Environment.SANDBOX]);
 assert.equal(applications(f).length,1);assert.equal(applications(f)[0].p_mode,'test');assert.equal(applications(f)[0].p_plan,'advanced');
 f.state.current=f.state.next;
 const resolved=await f.verify();assert.equal(resolved.plan,'basic');assert.equal(resolved.scheduledProductId,undefined);
});
test('an unpublished app recovers a TestFlight transaction after production HTTP 401, including an empty Apple response body',async()=>{
 for(const body of ['',JSON.stringify({errorCode:4010001,errorMessage:'Unauthorized'})]){
  const f=fixture();
  f.state.httpLookup=(env,id)=>env===apple.Environment.PRODUCTION
   ? new Response(body,{status:401}) : Response.json({signedTransactionInfo:'initial-'+id});
  const result=await f.submitVerify();
  assert.equal(result.status,200);assert.equal((await result.json()).mode,'test');
  assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION,apple.Environment.SANDBOX]);
  assert.deepEqual(applications(f).map(row=>row.p_mode),['test']);
 }
});
test('pre-release fallback requires genuine sandbox evidence and exposes only a safe failure code',async()=>{
 for(const [sandboxReply,reference] of [
  [()=>new Response('private failure details',{status:401}),'UM-AP-AUTH'],
  [()=>Response.json({errorCode:4040010,errorMessage:'private failure details'},{status:404}),'UM-AP-LOOKUP'],
  [()=>new Response('',{status:500}),'UM-AP-API'],
  [id=>Response.json({signedTransactionInfo:'initial-'+id}),'UM-AP-SIGNATURE'],
 ]){
  const f=fixture();f.state.forged=reference==='UM-AP-SIGNATURE';
  f.state.httpLookup=(env,id)=>env===apple.Environment.PRODUCTION?new Response('',{status:401}):sandboxReply(id);
  const response=await f.submitVerify(),body=await response.json();
  assert.equal(response.status,503);assert.ok(body.error.includes(reference));assert.ok(!body.error.includes('private'));
  const {storeErrorMessage}=require('./helpers/load-ts.cjs')('lib/store-billing-message.ts');
  const issue={code:body.code,message:body.error,status:response.status};
  for(const english of [true,false]){
   const message=storeErrorMessage(issue,english);
   assert.ok(message.endsWith('('+reference+')'));assert.ok(!message.includes('private'));
   if(reference==='UM-AP-AUTH')assert.match(message,english?/did not authorize UnoMesa/:/no autorizó a UnoMesa/);
  }
  assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION,apple.Environment.SANDBOX]);
  assert.deepEqual(applications(f),[]);
 }
 for(const [mode,expected] of [['live',apple.Environment.PRODUCTION],['test',apple.Environment.SANDBOX]]){
  const f=fixture(mode);f.state.httpLookup=()=>new Response('',{status:401});
  await assert.rejects(f.verification.verifyApple(purchase,mode),error=>error instanceof apple.APIException && error.httpStatusCode===401);
  assert.deepEqual(lookups(f),[expected]);assert.deepEqual(applications(f),[]);
 }
});
test('live lookup 403, rate limit, outage, unrelated 404 and invalid signed proof never fall through to sandbox',async()=>{
 for(const error of [new apple.APIException(403),new apple.APIException(429,4290000),new apple.APIException(503,5000001),
   new apple.APIException(404,4040005),new Error('connection reset')]){
  const f=fixture();f.state.lookupError=error;
  await assert.rejects(f.verify());assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION]);assert.deepEqual(applications(f),[]);
 }
 const signed=fixture();signed.state.signedMode=apple.Environment.PRODUCTION;signed.state.forged=true;
 await assert.rejects(signed.verify());assert.deepEqual(lookups(signed),[apple.Environment.PRODUCTION]);assert.deepEqual(applications(signed),[]);
 const afterLookup=fixture();afterLookup.state.signedMode=apple.Environment.PRODUCTION;
 afterLookup.state.statusError=new apple.APIException(404,apple.APIError.TRANSACTION_ID_NOT_FOUND);
 await assert.rejects(afterLookup.verify());assert.deepEqual(lookups(afterLookup),[apple.Environment.PRODUCTION]);assert.deepEqual(applications(afterLookup),[]);
});
test('foreign account token or forged Apple notification can never apply an entitlement',async()=>{
 const f=fixture();f.state.txToken='00000000-0000-4000-8000-000000000000';
 await assert.rejects(f.verify(),e=>e.code==='STORE_ACCOUNT_MISMATCH');assert.deepEqual(applications(f),[]);
 f.state.forged=true;assert.equal((await f.notify()).status,503);
 assert.equal(f.calls.filter(c=>c[0]==='notification').length,1);assert.deepEqual(applications(f),[]);
});
test('a signed new purchase waits for Apple to publish its status, even if the old period has a different token',async()=>{
 for(const priorToken of [token,'11111111-1111-4111-8111-111111111111']){
  const f=fixture();
  f.state.latest={transactionId:external,purchaseDate:1000,productId:'com.unomesa.basic.month',appAccountToken:priorToken};
  const result=await f.submitVerify();
  assert.equal(result.status,503);assert.equal((await result.json()).code,'STORE_APPLE_SYNC_PENDING');
  assert.deepEqual(applications(f),[]);
  f.state.latest={};
  assert.equal((await f.verify()).plan,'advanced');assert.equal(applications(f).length,1);
 }
});
test('Apple can publish the signed purchase before publishing its initial subscription status in the same environment',async()=>{
 for(const env of [apple.Environment.SANDBOX,apple.Environment.PRODUCTION]){
  for(const missing of ['empty list','empty group','not indexed']){
   const f=fixture();f.state.signedMode=env;
   if(missing==='not indexed')f.state.statusError=new apple.APIException(404,apple.APIError.ORIGINAL_TRANSACTION_ID_NOT_FOUND_RETRYABLE);
   else f.state.statusResponse={data:missing==='empty list'?[]:[{lastTransactions:[]}]};
   const response=await f.submitVerify();assert.equal(response.status,503);
   assert.equal((await response.json()).code,'STORE_APPLE_SYNC_PENDING');assert.deepEqual(applications(f),[]);
   assert.deepEqual(lookups(f),env===apple.Environment.PRODUCTION?[env]:[apple.Environment.PRODUCTION,env]);
   delete f.state.statusResponse;f.state.statusError=null;
   assert.equal((await f.verify()).plan,'advanced');assert.equal(applications(f).length,1);
  }
 }
});
test('malformed status data or non-retryable Apple 404 does not look like a newly purchased pending plan',async()=>{
 for(const response of [null,{}, {data:null},{data:[{}]},{data:[{lastTransactions:[{}]}]},
  {data:[{lastTransactions:[{originalTransactionId:'9999'}]}]}]){
  const f=fixture();f.state.statusResponse=response;
  await assert.rejects(f.verify(),/APPLE_STATE/);assert.deepEqual(applications(f),[]);
 }
 const f=fixture();f.state.signedMode=apple.Environment.PRODUCTION;
 f.state.statusError=new apple.APIException(404,apple.APIError.ORIGINAL_TRANSACTION_ID_NOT_FOUND);
 await assert.rejects(f.verify(),e=>e===f.state.statusError);
 assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION]);assert.deepEqual(applications(f),[]);
});
test('an older interactive receipt can recover the newer paid period of the same restaurant only',async()=>{
 const f=fixture();
 f.state.initial={purchaseDate:2000,productId:'com.unomesa.basic.month'};
 f.state.latest={transactionId:'7890',purchaseDate:3000};
 assert.equal((await f.verify()).plan,'advanced');
 f.state.initial.appAccountToken='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 await assert.rejects(f.verify(),e=>e.code==='STORE_ACCOUNT_MISMATCH'&&e.message.includes('UM-AP-CHAIN'));
 assert.equal(applications(f).length,1);
});
const historicalToken='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function withHistoricalPurchase(mode='test') {
 const f=fixture(mode);
 if(mode==='live')f.state.signedMode=apple.Environment.PRODUCTION;
 f.state.initial={purchaseDate:2000,expiresDate:2500,appAccountToken:historicalToken};
 f.state.latest={transactionId:'7890',purchaseDate:3000,transactionReason:'RENEWAL'};
 f.state.storedPurchase={restaurant_id:restaurant,provider:'apple',mode,external_id:external};
 if(mode==='test')f.state.shadowOriginal=external;
 else f.state.account={external_subscription_id:external};
 return f;
}
test('a terminal historical receipt can refresh only a previously bound current subscription without finishing the old transaction',async()=>{
 for(const mode of ['test','live']){
  const f=withHistoricalPurchase(mode);
  const result=await f.submitVerify(),body=await result.json();
  assert.equal(result.status,200);assert.equal(body.verified,true);assert.equal(body.finishSubmittedTransaction,false);
  assert.equal(body.plan,'advanced');assert.equal(body.mode,mode);
  assert.deepEqual(applications(f).map(a=>[a.p_restaurant,a.p_account_token,a.p_external,a.p_mode,a.p_replace]),[[restaurant,token,external,mode,false]]);
 }
});
test('a conflicting Apple token cannot bootstrap a claim from a different restaurant, environment or previously retired chain',async()=>{
 for(const mode of ['test','live']){
  for(const configure of [
   f=>{delete f.state.storedPurchase},
   f=>{f.state.storedPurchase.restaurant_id='another-restaurant'},
   f=>{f.state.storedPurchase.external_id='98765'},
   f=>{f.state.storedPurchase.provider='google_play'},
   f=>{f.state.storedPurchase.mode=mode==='test'?'live':'test'},
   f=>{f.state.shadowOriginal='98765';f.state.account={external_subscription_id:'98765'}},
   f=>{f.state.latest.appAccountToken='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},
   f=>{f.state.latest.transactionId=purchase},
   f=>{f.state.initial.expiresDate=Date.now()+3600000},
  ]){
   const f=withHistoricalPurchase(mode);configure(f);
   const response=await f.submitVerify(),body=await response.json();
   assert.equal(response.status,409);assert.equal(body.code,'STORE_ACCOUNT_MISMATCH');
   assert.ok(body.error.endsWith(mode==='test'?'(UM-AP-CHAIN-TEST)':'(UM-AP-CHAIN)'));assert.deepEqual(applications(f),[]);
  }
 }
});
test('contradictory last transactions for a single Apple original stay pending regardless of order',async()=>{
 for(const reverse of [false,true]){
  const f=fixture();
  const row={originalTransactionId:external,signedTransactionInfo:'latest',signedRenewalInfo:'renewal',status:apple.Status.ACTIVE};
  const conflicting={...row,status:apple.Status.REVOKED};
  f.state.statusResponse={data:[{lastTransactions:reverse?[conflicting,row]:[row,conflicting]}]};
  const result=await f.submitVerify();assert.equal(result.status,503);assert.equal((await result.json()).code,'STORE_APPLE_SYNC_PENDING');
  assert.deepEqual(applications(f),[]);
  f.state.statusResponse={data:[{lastTransactions:[row,row]}]};
  assert.equal((await f.verify()).verified,true);
 }
});
test('a unique newer Apple period wins over a signed expired period in either response order',async()=>{
 const old={originalTransactionId:external,signedTransactionInfo:'old-row',signedRenewalInfo:'old-renewal',status:apple.Status.EXPIRED};
 const current={originalTransactionId:external,signedTransactionInfo:'latest',signedRenewalInfo:'renewal',status:apple.Status.ACTIVE};
 for(const reverse of [false,true]){
  const f=fixture();
  f.state.transactions={'old-row':{transactionId:'800',appAccountToken:historicalToken,purchaseDate:800,expiresDate:1700,productId:'com.unomesa.basic.month'}};
  f.state.statusResponse={data:[{lastTransactions:reverse?[current,old]:[old,current]}]};
  const response=await f.submitVerify();assert.equal(response.status,200);assert.equal((await response.json()).plan,'advanced');
  assert.deepEqual(applications(f).map(r=>r.p_product),['com.unomesa.advanced.month']);
 }
 for(const override of [{status:apple.Status.BILLING_RETRY},{status:apple.Status.ACTIVE},{expiresDate:2100},{purchaseDate:2000}]){
  const f=fixture();
  const {status=old.status,...signed}=override;
  f.state.transactions={'old-row':{transactionId:'800',appAccountToken:historicalToken,purchaseDate:800,expiresDate:1700,...signed}};
  f.state.statusResponse={data:[{lastTransactions:[{...old,status},current]}]};
  const response=await f.submitVerify();assert.equal((await response.json()).code,'STORE_APPLE_SYNC_PENDING');assert.deepEqual(applications(f),[]);
 }
});
test('restore can discard its own definitively ended reference without any claim, plan change or StoreKit finish',async()=>{
 const ended=()=>{
  const f=fixture();
  f.state.initial={purchaseDate:2000,expiresDate:2500};
  f.state.latest={transactionId:'7890',purchaseDate:3000,expiresDate:3500,appAccountToken:historicalToken};
  f.state.status=apple.Status.EXPIRED;f.state.renew=0;
  return f;
 };
 for(const read of [f=>f.status(),f=>f.submitVerify()]){
  const f=ended(),response=await read(f);
  assert.equal(response.status,200);const body=await response.json();assert.equal(body.verified,false);assert.equal(body.reason,'expired_before_binding');
  assert.equal(body.finishSubmittedTransaction,undefined);assert.deepEqual(f.writes,[]);
 }
 for(const alter of [
  f=>{f.state.renew=1},f=>{f.state.status=apple.Status.BILLING_RETRY},f=>{f.state.renewal.isInBillingRetryPeriod=true},
  f=>{f.state.initial.appAccountToken='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},
  f=>{f.state.initial.expiresDate=Date.now()+100000},
  f=>{f.state.latest.expiresDate=Date.now()+100000;f.state.status=apple.Status.ACTIVE},
  f=>{f.state.shadowOriginal='98765'}
 ]){
  const f=ended();alter(f);
  const response=await f.status();assert.ok(response.status>=400);assert.deepEqual(f.writes,[]);
 }
 const f=ended();const response=await f.submitVerify(purchase,'12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
 assert.equal(response.status,409);assert.equal((await response.json()).code,'STORE_ACCOUNT_MISMATCH');assert.deepEqual(f.writes,[]);
 const held=await f.prepare('basic');assert.equal(held.status,409);assert.deepEqual(f.writes,[]);
});
const attempt='12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function expiredReplay({different=false,mode=null}={}) {
 const f=fixture(mode);
 f.state.status=apple.Status.EXPIRED;f.state.renew=0;
 f.state.initial={purchaseDate:2000,expiresDate:3000};
 f.state.latest=different?{transactionId:'7890',purchaseDate:3100,expiresDate:4000,appAccountToken:historicalToken}:{...f.state.initial};
 f.state.intent={restaurant_id:restaurant,owner_id:'owner',attempt,released_at:null,expires_at:new Date(Date.now()+60000).toISOString()};
 return f;
}
test('explicit purchase or restore can finish only the exact signed expired Sandbox transaction; it never grants a plan',async()=>{
 for(const different of [false,true]){
  for(const activeAttempt of [undefined,attempt]){
   const f=expiredReplay({different});
   const result=await f.submitVerify(purchase,activeAttempt,true);
   assert.equal(result.status,200);assert.deepEqual(await result.json(),{verified:false,reason:'expired_sandbox_transaction',mode:'test',finishReference:purchase});
   assert.deepEqual(f.writes,[]);
  }
  const f=expiredReplay({different});
  assert.equal((await (await f.status()).json()).finishReference,undefined);
  assert.equal((await (await f.submitVerify()).json()).finishReference,undefined);
 }
});
test('restoring an older, already owned expired Sandbox original skips it without affecting the current original',async()=>{
 for(const different of [false,true]){
  const f=expiredReplay({different});
  f.state.shadowOriginal='8888';
  f.state.storedPurchase={provider:'apple',mode:'test',external_id:external,restaurant_id:restaurant};
  const result=await f.submitVerify(purchase,undefined,true);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{verified:false,reason:'superseded'});
  assert.deepEqual(f.writes,[]);
  const duringCheckout=await f.submitVerify(purchase,attempt,true);
  assert.equal(duringCheckout.status,409);
  assert.deepEqual(f.writes,[]);
 }
});
test('only confirmed ownership yields a linked-to-another-restaurant message in English and Spanish',()=>{
 const {storeErrorMessage}=require('./helpers/load-ts.cjs')('lib/store-billing-message.ts');
 for(const english of [true,false]){
  const foreign=english?/linked to another restaurant/:/vinculada a otro restaurante/;
  const unconfirmed=storeErrorMessage({code:'STORE_ACCOUNT_MISMATCH',message:'private details UM-AP-TOKEN'},english);
  assert.match(unconfirmed,english?/could not confirm/:/No pudimos confirmar/);
  assert.match(unconfirmed,/\(UM-AP-TOKEN\)$/);
  assert.doesNotMatch(unconfirmed,/private details/);
  for(const code of ['STORE_APPLE_GROUP_CONFLICT_TEST','STORE_APPLE_GROUP_CONFLICT_LIVE']){
   const message=storeErrorMessage({code},english);
   assert.match(message,english?/purchase identifier differs/:/identificador de compra es distinto/);
   assert.match(message,english?/Restore purchases/:/Restaurar compras/);
   assert.doesNotMatch(message,english?/for another restaurant/:/para otro restaurante/);
  }
  const confirmed=storeErrorMessage({code:'STORE_ACCOUNT_MISMATCH',message:'UM-AP-CLAIM-TEST'},english);
  assert.match(confirmed,foreign);
 }
});
test('a fully ended sandbox reference predating a new Apple checkout is historical even with the new attempt armed',async()=>{
 for(const different of [false,true]){
  const f=expiredReplay({different,mode:'live'});
  f.state.account={owner_id:'owner',external_subscription_id:null,switch_attempt:attempt,
   switch_started_at:new Date(6000).toISOString(),switch_pending_at:new Date(6500).toISOString()};
  const status=await f.status();
  assert.equal(status.status,200);
  const passive=await status.json();
  assert.equal(passive.verified,false);assert.equal(passive.reason,'expired_before_binding');assert.equal(passive.finishReference,undefined);
  const restore=await f.submitVerify(purchase,undefined,true);
  assert.equal(restore.status,200);assert.equal((await restore.json()).finishReference,purchase);
  const checkout=await f.submitVerify(purchase,attempt,true);
  assert.equal(checkout.status,200);
  assert.deepEqual(await checkout.json(),{verified:false,reason:'expired_sandbox_transaction',mode:'test',finishReference:purchase});
  assert.deepEqual(f.writes,[]);
  delete f.state.account.switch_pending_at;
  const prepared=await f.prepare('basic');
  assert.equal(prepared.status,200);assert.equal((await prepared.json()).accountToken,token);
  assert.deepEqual(f.writes.map(w=>w.name),['v2_billing_switch_mobile']);
 }
});
test('an open Apple checkout never settles an ambiguous, foreign or overlapping sandbox history',async()=>{
 for(const alter of [
  f=>{f.state.latest.expiresDate=6000},f=>{f.state.initial.expiresDate=6500},
  f=>{f.state.account.switch_started_at=new Date(Date.now()+60000).toISOString()},
  f=>{f.state.root={owner_id:'another-owner'}},
  f=>{f.state.storedPurchase={provider:'apple',mode:'test',external_id:external,restaurant_id:'another-restaurant'};f.state.latest.expiresDate=6500},
  f=>{f.state.shadowOriginal='8888'}
 ]){
  const f=expiredReplay({different:true,mode:'live'});
  f.state.account={owner_id:'owner',external_subscription_id:null,switch_attempt:attempt,switch_started_at:new Date(6000).toISOString()};
  alter(f);
  const passive=await f.status();assert.ok(passive.status>=400);
  const explicit=await f.submitVerify(purchase,attempt,true);
  assert.ok(explicit.status>=400);assert.equal((await explicit.json()).finishReference,undefined);assert.deepEqual(f.writes,[]);
 }
});
test('a foreign Sandbox history ending before the open checkout is read-only evidence for the caller',async()=>{
 const f=expiredReplay({different:true,mode:'live'});
 f.state.account={owner_id:'owner',external_subscription_id:null,switch_attempt:attempt,switch_started_at:new Date(6000).toISOString()};
 f.state.storedPurchase={provider:'apple',mode:'test',external_id:external,restaurant_id:'another-restaurant'};
 const passive=await f.status();
 assert.equal(passive.status,200);
 const result=await passive.json();
 assert.equal(result.reason,'expired_foreign_sandbox_history');
 assert.equal(result.verified,false);assert.equal(result.finishReference,undefined);
 const explicit=await f.submitVerify(purchase,attempt,true);
 assert.equal(explicit.status,409);assert.equal((await explicit.json()).finishReference,undefined);
 assert.deepEqual(f.writes,[]);
});
test('a terminal Sandbox receipt with a different purchase marker is history only when it predates any outstanding sheet',async()=>{
 const scenario=()=>{
  const f=expiredReplay();f.state.txToken=historicalToken;
  f.state.intent.first_sheet_state='armed';
  f.state.intent.first_sheet_started_at=new Date(4000).toISOString();
  return f;
 };
 for(const claim of [undefined,'another-restaurant']){
  const f=scenario();
  if(claim)f.state.storedPurchase={restaurant_id:claim,provider:'apple',mode:'test',external_id:external};
  for(const result of [await f.status(),await f.submitVerify(purchase,undefined,true)]){
   assert.equal(result.status,200);
   const body=await result.json();
   assert.equal(body.verified,false);assert.equal(body.reason,'unrelated_ended_sandbox_history');
   assert.equal(body.finishReference,undefined);assert.equal(body.sandboxAccessUntil,undefined);
  }
  assert.deepEqual(f.writes,[]);
 }
 for(const amend of [
  f=>{f.state.intent.first_sheet_started_at=new Date(3000).toISOString();},
  f=>{f.state.intent.first_sheet_state='pending';f.state.intent.first_sheet_started_at=new Date(2500).toISOString();},
  f=>{f.state.intent.first_sheet_started_at=null;},
  f=>{f.state.signedMode=apple.Environment.PRODUCTION;},
  f=>{f.state.status=apple.Status.BILLING_RETRY;},
  f=>{f.state.renew=1;},
  f=>{f.state.status=apple.Status.ACTIVE;f.state.latest.expiresDate=f.state.initial.expiresDate=Date.now()+86400000;},
 ]){
  const f=scenario();amend(f);
  const res=await f.submitVerify(purchase,undefined,true),body=await res.json();
  assert.ok(res.status>=400);assert.equal(body.finishReference,undefined);assert.deepEqual(f.writes,[]);
 }
 const f=scenario();const postPurchase=await f.submitVerify(purchase,attempt,true);
 assert.equal(postPurchase.status,409);assert.deepEqual(f.writes,[]);
});
test('terminal sandbox finish is denied for retained or foreign subscriptions, live, invalid evidence, or a non-current attempt',async()=>{
 for(const alter of [
  f=>{f.state.signedMode=apple.Environment.PRODUCTION},
  f=>{f.state.status=apple.Status.ACTIVE},f=>{f.state.renew=1},f=>{f.state.status=apple.Status.BILLING_RETRY},
  f=>{f.state.renewal.isInBillingRetryPeriod=true},f=>{f.state.renewal.gracePeriodExpiresDate=Date.now()+10000},
  f=>{f.state.initial.expiresDate=Date.now()+10000},f=>{f.state.initial.revocationDate=Date.now()+10000},
  f=>{f.state.initial.productId='unknown'},f=>{f.state.initial.purchaseDate=NaN},f=>{f.state.latest.purchaseDate=-2},
  f=>{f.state.initial.appAccountToken='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},
  f=>{f.state.shadowOriginal='8888'},f=>{f.state.storedPurchase={provider:'apple',mode:'test',external_id:external,restaurant_id:'another-owner'}},
  f=>{f.state.latest.transactionId=purchase},f=>{f.state.root={owner_id:'changed-owner'}},
  f=>{f.state.root={lemon_subscription_id:'other-provider'}},f=>{f.state.root={stripe_subscription_id:'other-provider'}},
  f=>{f.state.intent.restaurant_id='another-owner'},f=>{f.state.intent.owner_id='another-owner'},
  f=>{f.state.intent.attempt='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},f=>{f.state.intent.released_at=new Date().toISOString()},
  f=>{f.state.intent.expires_at=new Date(Date.now()-1000).toISOString()},
 ]){
  const f=expiredReplay({different:true});alter(f);
  const result=await f.submitVerify(purchase,attempt,true),body=await result.json();
  assert.equal(body.finishReference,undefined);assert.notEqual(body.reason,'expired_sandbox_transaction');assert.deepEqual(f.writes,[]);
 }
 const held=expiredReplay({different:true,mode:'live'});
 held.state.account={owner_id:'owner',switch_started_at:new Date().toISOString(),external_subscription_id:null};
 const result=await held.submitVerify(purchase,undefined,true);
 assert.equal((await result.json()).finishReference,undefined);assert.deepEqual(held.writes,[]);
});
test('a known foreign active current token yields distinct guidance only for the owner of the older submitted receipt',async()=>{
 const f=expiredReplay({different:true});f.state.status=apple.Status.ACTIVE;f.state.latest.expiresDate=Date.now()+100000;
 f.state.identities={[historicalToken]:{restaurant_id:'another-restaurant'}};
 for(const environment of [apple.Environment.SANDBOX,apple.Environment.PRODUCTION]){
  f.state.signedMode=environment;
  const result=await f.submitVerify(purchase,attempt,true),body=await result.json();
  assert.equal(result.status,409);assert.equal(body.code,'STORE_ACCOUNT_MISMATCH');
  assert.ok(body.error.endsWith(environment===apple.Environment.SANDBOX?'(UM-AP-CHAIN-OTHER-TEST)':'(UM-AP-CHAIN-OTHER)'));
  assert.ok(!body.error.includes('another-restaurant'));assert.equal(body.finishReference,undefined);
 }
 delete f.state.identities;
 const ambiguous=await (await f.submitVerify(purchase,attempt,true)).json();
 assert.ok(ambiguous.error.endsWith('(UM-AP-CHAIN)'));assert.deepEqual(f.writes,[]);
});
test('a first late live renewal reports the current signed period to the owner while retaining the selected provider',async()=>{
 const f=fixture('live');
 f.state.signedMode=apple.Environment.PRODUCTION;
 f.state.boundProvider='google_play';f.state.account={switch_started_at:new Date(3000).toISOString()};
 f.state.initial={transactionReason:'PURCHASE',purchaseDate:1000};
 f.state.latest={transactionReason:'RENEWAL',purchaseDate:9000};
 const response=await f.notify();
 assert.equal(response.status,200);assert.equal((await response.json()).reason,'late_apple_charge_recorded');
 assert.deepEqual(f.writes.map(x=>x.name),['v2_record_late_apple_charge']);
 const notice=f.writes[0].args;
 assert.equal(notice.p_restaurant,restaurant);assert.equal(notice.p_token,token);
 assert.equal(notice.p_original,external);assert.equal(notice.p_transaction,purchase);assert.equal(notice.p_ended,false);
 assert.equal(notice.p_purchase_at,new Date(9000).toISOString());
});
test('a signed notification for a bound original may read the latest token despite a legacy original without a token',async()=>{
 const f=fixture();f.state.initial={appAccountToken:undefined};
 const response=await f.notify();
 assert.equal(response.status,200);assert.equal(applications(f).length,1);assert.equal(applications(f)[0].p_account_token,token);
 await assert.rejects(f.verify(),/APPLE_BINDING/);assert.equal(applications(f).length,1);
});
test('a later renewal on a reused Apple original cannot make a historical purchase look newly initiated',async()=>{
 const f=fixture();
 f.state.initial={transactionReason:'PURCHASE',purchaseDate:1000};
 f.state.latest={transactionId:purchase,transactionReason:'RENEWAL',purchaseDate:3000};
 const history=await f.verification.verifyApple(external);
 assert.equal(history.external,external);
 assert.equal(history.submittedTransactionId,external);assert.equal(history.currentTransactionId,purchase);
 assert.equal(history.purchasedAt,3000);assert.equal(history.applePurchaseAt,1000);
 f.state.initial={transactionReason:'RENEWAL',purchaseDate:3000};
 const renewal=await f.verification.verifyApple(purchase);
 assert.equal(renewal.submittedTransactionId,renewal.currentTransactionId);assert.equal(renewal.applePurchaseAt,undefined);
 f.state.initial={transactionReason:'PURCHASE',purchaseDate:4000};f.state.latest={transactionReason:'PURCHASE',purchaseDate:4000};
 const newSale=await f.verification.verifyApple(purchase);
 assert.equal(newSale.external,external);assert.equal(newSale.submittedTransactionId,newSale.currentTransactionId);
 assert.equal(newSale.applePurchaseAt,4000);
});
test('returning from another provider accepts a new purchase on the old Apple chain but not historical restores or renewals',async()=>{
 const f=fixture('live');
 f.state.signedMode=apple.Environment.PRODUCTION;
 f.state.account={owner_id:'owner',external_subscription_id:null,switch_started_at:new Date(2000).toISOString()};
 f.state.latest={transactionId:purchase,transactionReason:'RENEWAL',purchaseDate:4000};
 f.state.initial={transactionReason:'PURCHASE',purchaseDate:1000};
 // The old original now sees a newer renewal in Apple's subscription status.
 assert.equal((await (await f.submitVerify(external)).json()).verified,false);
 assert.equal((await f.background()).verified,false);
 f.state.initial={transactionReason:'RENEWAL',purchaseDate:4000};
 assert.equal((await (await f.submitVerify()).json()).verified,false);
 assert.deepEqual(applications(f),[]);
 // The customer now starts the purchase again, on the same subscription chain.
 f.state.initial={transactionReason:'PURCHASE',purchaseDate:5000};
 f.state.latest={transactionId:purchase,transactionReason:'PURCHASE',purchaseDate:5000};
 const response=await f.submitVerify();
 assert.equal(response.status,200);assert.equal((await response.json()).verified,true);
 assert.equal(applications(f).length,1);assert.equal(applications(f)[0].p_external,external);
});
test('transactions with missing or contradictory identity, ownership, chronology or chain cannot grant a plan',async()=>{
 for(const [section,override] of [
  ['initial',{transactionId:'77777'}],['initial',{type:'Consumable'}],['initial',{inAppOwnershipType:'FAMILY_SHARED'}],
  ['initial',{appAccountToken:undefined}],['initial',{productId:'com.unomesa.intermediate.month'}],
  ['latest',{transactionId:undefined}],['latest',{transactionId:'77777',purchaseDate:undefined}],
  ['latest',{transactionId:'77777',purchaseDate:2000}],['latest',{originalTransactionId:'88888'}],
  ['renewal',{originalTransactionId:'88888'}],['latest',{appAccountToken:undefined}],
 ]){
  const f=fixture();f.state[section]=override;
  await assert.rejects(f.verify());assert.deepEqual(applications(f),[]);
 }
});
test('revoked status and future renewal instructions never activate a refunded or scheduled plan',async()=>{
 const f=fixture();const now=Date.now()-1000;
 f.state.initial={revocationDate:now};
 await assert.rejects(f.verify(),e=>e.code==='STORE_APPLE_SYNC_PENDING');assert.deepEqual(applications(f),[]);
 f.state.latest={revocationDate:now};f.state.status=apple.Status.REVOKED;f.state.renew=0;
 const refunded=await f.verification.verifyApple(purchase);
 assert.equal(refunded.active,false);assert.equal(refunded.ended,true);assert.equal(refunded.until,new Date(now).toISOString());
 f.state.initial={};f.state.latest={};f.state.status=apple.Status.ACTIVE;f.state.renew=1;
 const scheduled=await f.verify();
 assert.equal(scheduled.plan,'advanced');assert.equal(scheduled.scheduledProductId,'com.unomesa.basic.month');
});
test('Apple releases only an ended verified period without grace or collection',async()=>{
 const f=fixture();const past=Date.now()-10000,future=Date.now()+3600000;
 f.state.status=apple.Status.EXPIRED;f.state.latest={expiresDate:past};
 assert.equal((await f.verification.verifyApple(purchase)).ended,true);
 for(const renewal of [{isInBillingRetryPeriod:true},{gracePeriodExpiresDate:future}]){
  f.state.renewal=renewal;
  await assert.rejects(f.verification.verifyApple(purchase),e=>e.code==='STORE_APPLE_SYNC_PENDING');
 }
 f.state.renewal={};f.state.latest={expiresDate:future};
 await assert.rejects(f.verification.verifyApple(purchase),e=>e.code==='STORE_APPLE_SYNC_PENDING');
 f.state.latest={revocationDate:past};f.state.status=apple.Status.REVOKED;
 for(const renew of [1,undefined,0]){
  f.state.renew=renew;
  assert.equal((await f.verification.verifyApple(purchase)).ended,renew===0);
 }
});
test('an elapsed deadline on an active or grace status waits for Apple without replacing the trial, changing access or releasing checkout',async()=>{
 const elapsed=Date.now()-60000,future=Date.now()+3600000;
 for(const mode of ['live','test']){
  for(const status of [apple.Status.ACTIVE,apple.Status.BILLING_GRACE_PERIOD]){
   for(const bound of [false,true]){
    const f=fixture(bound?mode:null);
    f.state.signedMode=mode==='live'?apple.Environment.PRODUCTION:apple.Environment.SANDBOX;
    f.state.account={external_subscription_id:external,owner_id:'owner'};
    f.state.status=status;
    f.state.initial={expiresDate:elapsed};
    f.state.latest={expiresDate:elapsed};
    if(status===apple.Status.BILLING_GRACE_PERIOD)f.state.renewal={gracePeriodExpiresDate:elapsed};
    await assert.rejects(f.verify(),e=>e.code==='STORE_APPLE_SYNC_PENDING');
    assert.deepEqual(f.writes,[]);
    if(status===apple.Status.ACTIVE)f.state.latest.expiresDate=future;
    else f.state.renewal.gracePeriodExpiresDate=future;
    const active=await f.verify();
    assert.equal(active.status,'active');
    assert.equal(active.can_checkout,false);
    assert.equal(applications(f).length,1);
   }
  }
 }
});
test('an unknown Apple status or an active copy marked as already upgraded never overwrites the entitlement',async()=>{
 const f=fixture();
 for(const status of [undefined,99]){
  f.state.status=status;await assert.rejects(f.verify(),/APPLE_STATE/);assert.deepEqual(applications(f),[]);
 }
 f.state.status=apple.Status.ACTIVE;f.state.latest={isUpgraded:true};
 await assert.rejects(f.verify(),e=>e.code==='STORE_APPLE_SYNC_PENDING');assert.deepEqual(applications(f),[]);
});
test('a signed notification or existing source with a known environment is verified only there',async()=>{
 for(const [mode,signedMode,expected] of [
  ['live',apple.Environment.SANDBOX,apple.Environment.PRODUCTION],
  ['test',apple.Environment.PRODUCTION,apple.Environment.SANDBOX],
 ]){
  const f=fixture();f.state.signedMode=signedMode;
  await assert.rejects(f.verification.verifyApple(purchase,mode),error=>error instanceof apple.APIException&&error.apiError===apple.APIError.TRANSACTION_ID_NOT_FOUND);
  assert.deepEqual(lookups(f),[expected]);
 }
});

test('a plan change after a renewal passes StoreKit the verified original ID rather than the latest transaction ID',async()=>{
 const f=fixture();
 const response=await f.prepare('basic'),body=await response.json();
 assert.equal(response.status,200,JSON.stringify(body));
 assert.notEqual(purchase,external);
 assert.equal(body.productId,'com.unomesa.basic.month');
 assert.equal(body.replacement,external);
 assert.equal(body.accountToken,token);
});

test('a provider change before or during Apple verification returns actionable, localized guidance without a second payment',async()=>{
 const messages=require('./helpers/load-ts.cjs')('lib/store-billing-message.ts');
 for(const during of [false,true]){
  const f=fixture(during?null:'live');f.state.signedMode=apple.Environment.PRODUCTION;
  if(during)f.state.applyError='STORE_PROVIDER_CONFLICT';
  else f.state.boundProvider='google_play';
  const response=await f.submitVerify(),body=await response.json();
  assert.equal(response.status,409);assert.equal(body.code,'STORE_PROVIDER_CHANGED');
  assert.equal(applications(f).length,0);
  assert.match(messages.storeErrorMessage(body,true),/Apple subscriptions.*contact UnoMesa support before paying again/);
  assert.match(messages.storeErrorMessage(body,false),/suscripciones de Apple.*contacta a soporte de UnoMesa antes de volver a pagar/);
 }
});
test('automated billing retention only blocks an unexpired open checkout; an unknown database result also retains the tenant',async()=>{
 const {canDeleteBillingData}=require('./helpers/load-ts.cjs')('lib/billing-provider.ts',{
  './billing-server':{BillingError:class extends Error{}},'./billing-lemon-provider':{},'./billing-stripe-provider':{},
  './store-billing-server':{storeAdapter:{}},'./lemon-squeezy':{},
 });
 const now=Date.now(),future=new Date(now+60000).toISOString(),past=new Date(now-60000).toISOString();
 const row={restaurant_id:restaurant,released_at:null,expires_at:future};
 for(const [intent,dbFailure,allowed] of [
  [null,false,true],[row,false,false],[{...row,released_at:past},false,true],
  [{...row,expires_at:past},false,true],[{...row,restaurant_id:'different'},false,true],[null,true,false],
 ]){
  const seen=[],readStarted=Date.now();
  const admin={from(table){
   seen.push(table);
   let matches=true;
   return {select(){return this;},
    eq(key,value){assert.equal(key,'restaurant_id');assert.equal(value,restaurant);matches&&=intent?.[key]===value;return this;},
    is(key,value){assert.equal(key,'released_at');assert.equal(value,null);matches&&=intent?.[key]===null;return this;},
    gt(key,cutoff){assert.equal(key,'expires_at');assert.ok(Date.parse(cutoff)>=readStarted&&Date.parse(cutoff)<=Date.now());matches&&=intent?.[key]>cutoff;return this;},
    async maybeSingle(){
     if(table==='v2_payment_accounts')return {data:null};
     assert.equal(table,'v2_apple_checkout_intents');
     if(dbFailure)return {data:null,error:{message:'temporarily unavailable'}};
     return {data:matches?intent:null};
    }};
  }};
  assert.equal(await canDeleteBillingData(admin,restaurant),allowed);
  assert.deepEqual(seen,['v2_payment_accounts','v2_apple_checkout_intents']);
 }
});

function withLegacyOwner(mode,signedToken){
 const f=fixture(mode);
 f.state.signedMode=mode==='test'?apple.Environment.SANDBOX:apple.Environment.PRODUCTION;
 f.state.account={owner_id:'owner',external_subscription_id:external};
 if(mode==='test')f.state.shadowOriginal=external;
 f.state.storedPurchase={provider:'apple',mode,external_id:external,restaurant_id:restaurant};
 f.state.txToken=signedToken;
 return f;
}
test('previously claimed Apple original survives missing or rotated current token in its authenticated environment',async()=>{
 for(const mode of ['test','live'])for(const signedToken of [undefined,historicalToken]){
  const f=withLegacyOwner(mode,signedToken);
  const r=await f.submitVerify(purchase),body=await r.json();
  assert.equal(r.status,200);assert.equal(body.verified,true);assert.equal(body.mode,mode);
  assert.equal(applications(f).length,1);assert.equal(applications(f)[0].p_account_token,token);
  const notify=await f.notify();assert.equal(notify.status,200);assert.equal((await notify.json()).verified,true);
 }
});
test('a Settings plan change can locate an unmarked newer Sandbox transaction only for the owner of the old signed period and claimed original',async()=>{
 function settingsChange(mode,currentToken){
  const f=withLegacyOwner(mode,currentToken);
  f.state.initial={appAccountToken:token,productId:'com.unomesa.basic.month',isUpgraded:true,purchaseDate:2000};
  f.state.latest={transactionId:'7890',purchaseDate:3000,productId:'com.unomesa.advanced.month'};
  return f;
 }
 for(const marker of [undefined,historicalToken]){
  const f=settingsChange('test',marker);
  const res=await f.submitVerify(purchase),body=await res.json();
  assert.equal(res.status,200);assert.equal(body.productId,'com.unomesa.advanced.month');
  assert.equal(body.sandboxCurrentTransactionId,'7890');assert.equal(body.sandboxAccessPending,true);
  assert.equal(body.sandboxAccessUntil,undefined);assert.equal(body.finishSubmittedTransaction,false);
 }
 for(const [mode,marker,alter] of [
  ['live',undefined,()=>{}],
  ['test',undefined,f=>{delete f.state.storedPurchase;}],
  ['test',undefined,f=>{f.state.storedPurchase.restaurant_id='another-restaurant';}],
  ['test',historicalToken,f=>{f.state.identities={[historicalToken]:{restaurant_id:'another-restaurant'}};}],
  ['test',undefined,f=>{f.state.initial.isUpgraded=false;}],
  ['test',undefined,f=>{f.state.account.owner_id='different-owner';}],
  ['test',undefined,f=>{f.state.initial.appAccountToken=historicalToken;}],
 ]){
  const f=settingsChange(mode,marker);alter(f);
  const res=await f.submitVerify(purchase),body=await res.json();
  assert.ok(res.status>=400);assert.equal(body.sandboxCurrentTransactionId,undefined);
  assert.equal(body.sandboxAccessUntil,undefined);assert.deepEqual(applications(f),[]);
 }
});
test('no legacy signature marker or unregistered marker cannot bootstrap or override a foreign claimed chain',async()=>{
 for(const change of [
  f=>{delete f.state.storedPurchase;}, f=>{f.state.storedPurchase.restaurant_id='other';},
  f=>{f.state.storedPurchase.mode='live';},f=>{f.state.account.owner_id='other';},
  f=>{f.state.identities={[historicalToken]:{restaurant_id:'other'}};},
  f=>{f.state.forged=true;},
 ]){
  const f=withLegacyOwner('test',historicalToken);change(f);
  const r=await f.submitVerify(purchase);assert.notEqual(r.status,200);
  assert.deepEqual(applications(f),[]);
 }
 const unknown=withLegacyOwner('test',undefined);delete unknown.state.storedPurchase;
 const r=await unknown.submitVerify();assert.notEqual(r.status,200);assert.deepEqual(applications(unknown),[]);
});
test('preflight sends exact currently verified original and signed transaction only to an opted-in owner',async()=>{
 for(const mode of ['live','test']){
  const f=withLegacyOwner(mode,undefined);
  const r=await f.prepareHints();
  assert.equal(r.status,200);const body=await r.json();
  assert.deepEqual(body.appleBoundOriginals,{[mode]:external});assert.deepEqual(body.appleBoundTransactionIds,{[mode]:purchase});
  assert.deepEqual(applications(f),[]);
  const ordinary=await (await f.prepareHints(false)).json();assert.equal(ordinary.appleBoundOriginals,undefined);
 }
 for(const change of [
  f=>{delete f.state.storedPurchase;},f=>{f.state.storedPurchase.restaurant_id='another-tenant';},
  f=>{f.state.signedMode=apple.Environment.PRODUCTION;},f=>{f.state.forged=true;},
  f=>{f.state.identities={[historicalToken]:{restaurant_id:'other'}};},
  f=>{f.state.renew=0;f.state.status=apple.Status.EXPIRED;f.state.latest={expiresDate:Date.now()-1000};},
 ]){
  const f=withLegacyOwner('test',historicalToken);change(f);
  const r=await f.prepareHints(),body=await r.json();assert.equal(r.status,200);
  assert.equal(body.appleBoundOriginals,undefined);assert.equal(body.appleBoundTransactionIds,undefined);assert.deepEqual(applications(f),[]);
 }
});

function clearedSandbox(){
 const f=fixture();
 const now=Date.now(), expiry=new Date(now-3*86400000).toISOString();
 Object.assign(f.state,{shadowOriginal:'8888',shadowUntil:expiry,
  current:'com.unomesa.basic.month',next:'com.unomesa.basic.month',
  storedPurchase:{restaurant_id:restaurant,provider:'apple',mode:'test',external_id:'8888',verified_until:expiry},
  previousFailure:new apple.APIException(404,apple.APIError.TRANSACTION_ID_NOT_FOUND),
  intent:{owner_id:'owner',restaurant_id:restaurant,attempt,first_sheet_state:'armed',first_sheet_product:'com.unomesa.basic.month',
    first_sheet_started_at:new Date(now-30000).toISOString(),released_at:null,expires_at:new Date(now+60000).toISOString()},
  initial:{transactionReason:'PURCHASE',purchaseDate:now-10000},latest:{purchaseDate:now-10000}});
 return f;
}
test('sandbox reset: verified Basic can replace a missing past four-location test without any live write',async()=>{
 const f=clearedSandbox();
 const response=await f.submitVerify(purchase,attempt);
 const body=await response.json();
 assert.equal(response.status,200,JSON.stringify(body));assert.equal(body.mode,'test');assert.equal(body.status,'active');
 assert.deepEqual(applications(f).map(x=>[x.p_mode,x.p_replace,x.p_product]),[['test',true,'com.unomesa.basic.month']]);
 assert.equal(f.writes.some(x=>x.name==='v2_apple_settle_first_sheet'),true);
 assert.equal(f.writes.some(x=>x.name==='v2_store_apply'),false);
});
test('sandbox reset: no replacement for unclear old ownership, overlap, API outages or live purchases', async()=>{
 for(const change of [
  f=>{f.state.storedPurchase=null},f=>{f.state.storedPurchase.restaurant_id='other'},
  f=>{f.state.shadowUntil=new Date(Date.now()+60000).toISOString()},
  f=>{f.state.storedPurchase.verified_until=new Date(Date.now()-2000).toISOString()},
  f=>{f.state.previousFailure=new apple.APIException(503,5000001)},
  f=>{f.state.previousFailure=new apple.APIException(401,4010001)},
  f=>{f.state.previousFailure=new apple.APIException(404,4040005)},
  f=>{f.state.txToken='foreign'}, f=>{f.state.initial.transactionReason='RENEWAL'},
  f=>{f.state.signedMode=apple.Environment.PRODUCTION;f.state.previousFailure=null;f.state.lookupError=new apple.APIException(404,4040010)}
 ]){
  const f=clearedSandbox();change(f);
  const response=await f.submitVerify(purchase,attempt);
  assert.ok(response.status>=400,String(change));assert.deepEqual(f.writes,[]);
 }
 const f=fixture('live');f.state.signedMode=apple.Environment.PRODUCTION;
 f.state.account={external_subscription_id:'8888'};f.state.previousFailure=new apple.APIException(404,4040010);
 assert.equal((await f.submitVerify()).status,503);assert.deepEqual(f.writes,[]);
});
test('sandbox reset: verified expired new sheet closes only the matching attempt and never grants expired access',async()=>{
 const f=clearedSandbox();
 f.state.status=apple.Status.EXPIRED;f.state.renew=0;
 f.state.initial.expiresDate=f.state.latest.expiresDate=Date.now()-500;
 const result=await f.submitVerify(purchase,attempt,true);
 const body=await result.json();
 assert.equal(result.status,200,JSON.stringify(body));assert.equal(body.reason,'expired_sandbox_transaction');
 assert.equal(body.finishReference,purchase);assert.equal(body.verified,false);
 assert.deepEqual(f.writes.map(x=>x.name),['v2_apple_settle_first_sheet']);
});
function missingCurrent(){
 const f=fixture(),now=Date.now();
 f.state.lookupError=new apple.APIException(404,apple.APIError.TRANSACTION_ID_NOT_FOUND);
 f.state.initial={purchaseDate:now-10000,expiresDate:now+60000,transactionReason:'PURCHASE'};
 f.state.latest={...f.state.initial};
 return f;
}
test('sandbox lookup: only the verified StoreKit JWS plus matching signed Apple status recovers a missing current ID',async()=>{
 const f=missingCurrent();
 const response=await f.submitVerify(purchase,attempt,false,'initial-'+purchase);
 assert.equal(response.status,200);assert.equal((await response.json()).mode,'test');
 assert.deepEqual(applications(f).map(x=>x.p_mode),['test']);
 assert.deepEqual(lookups(f),[apple.Environment.PRODUCTION,apple.Environment.SANDBOX]);
});
test('sandbox lookup: rejects wrong signature, identifier, environment, owner, period, missing status or failed renewal checks',async()=>{
 for(const change of [
  f=>{f.state.forged=true}, f=>{f.state.initial.transactionId='9999'},
  f=>{f.state.initial.environment='Production'}, f=>{f.state.txToken='wrong-token'},
  f=>{f.state.initial.productId='com.unomesa.basic.month'}, f=>{f.state.initial.appAccountToken=null},
  f=>{f.state.initial.expiresDate+=5000},f=>{f.state.latest.purchaseDate-=1000},
  f=>{f.state.statusError=new apple.APIException(404,4040010)}, f=>{f.state.statusResponse={data:[]}},
  f=>{f.state.renewal.originalTransactionId='7777'},f=>{f.state.initial.isUpgraded=true}
 ]){
  const f=missingCurrent();change(f);
  const result=await f.submitVerify(purchase,attempt,false,'initial-'+purchase);
  assert.ok(result.status>=400,String(change));assert.deepEqual(f.writes,[]);
 }
});
test('sandbox reset: expired transaction cannot settle a different checkout or an active prior period',async()=>{
 for(const change of [
   f=>{f.state.intent.first_sheet_started_at=new Date().toISOString()}, f=>{f.state.intent.first_sheet_product='com.unomesa.advanced.month'},
   f=>{f.state.intent.owner_id='other'}, f=>{f.state.intent.attempt='different'},
   f=>{f.state.storedPurchase.restaurant_id='not-owner'}, f=>{f.state.shadowUntil=new Date(Date.now()+30000).toISOString()}
 ]){
  const f=clearedSandbox();
  f.state.status=apple.Status.EXPIRED;f.state.renew=0;f.state.initial.expiresDate=f.state.latest.expiresDate=Date.now()-500;
  change(f);const result=await f.submitVerify(purchase,attempt,true);
  assert.ok(result.status>=400,String(change));assert.deepEqual(f.writes,[]);
 }
});
