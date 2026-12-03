const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const future=new Date(Date.now()+86400000).toISOString();
function setup(){let calls=[],acks=0;const data={subscriptionState:'SUBSCRIPTION_STATE_ACTIVE',externalAccountIdentifiers:{obfuscatedExternalAccountId:'restaurant-token'},acknowledgementState:'ACKNOWLEDGEMENT_STATE_PENDING',lineItems:[{productId:'unomesa_advanced',expiryTime:future,autoRenewingPlan:{autoRenewEnabled:true},offerDetails:{basePlanId:'monthly'}}]};
 const env={GOOGLE_PLAY_BILLING_MODE:'live',GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:'{}',APPLE_BILLING_MODE:'test',STORE_TEST_RESTAURANT_IDS:'allowed'};
 const cache={};function load(file){file=path.resolve(file);if(cache[file])return cache[file].exports;const m={exports:{}};cache[file]=m;const src=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const req=name=>{if(name==='./billing-server')return {BillingError:class extends Error{constructor(message,status,code){super(message);this.status=status;this.code=code;}}};if(name==='google-auth-library')return {GoogleAuth:class{async getClient(){return {request:async req=>{calls.push(req);if(req.method==='POST')acks++;return {data};}}}},OAuth2Client:class{async verifyIdToken(){throw new Error('bad signature')}}};if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));return require(name);};
 vm.runInNewContext(src,{exports:m.exports,module:m,require:req,process:{env,cwd:process.cwd},Buffer,Date,console});return m.exports;}
 return {data,env,calls,get acks(){return acks;},verify:load('lib/store-verification.ts')};}
test('Google verifies package endpoint and maps base plan, server identity, price plan and renewal',async()=>{const x=setup(),p=await x.verify.verifyGoogle('purchase-token');assert.equal(p.plan,'advanced');assert.equal(p.cycle,'month');assert.equal(p.active,true);assert.equal(p.accountToken,'restaurant-token');assert.match(x.calls[0].url,/applications\/com.unomesa.android\/purchases\/subscriptionsv2\/tokens\/purchase-token$/);assert.equal(x.acks,0);await p.acknowledge();assert.equal(x.acks,1);});
test('pending purchases, wrong environment, unknown products, absent identities and invalid expiry fail closed',async()=>{for(const change of [x=>x.data.subscriptionState='SUBSCRIPTION_STATE_PENDING',x=>x.data.testPurchase={},x=>x.data.lineItems[0].productId='foreign',x=>delete x.data.externalAccountIdentifiers,x=>x.data.lineItems[0].expiryTime='invalid']){const x=setup();change(x);await assert.rejects(x.verify.verifyGoogle('purchase-token'));assert.equal(x.acks,0);}});
test('Google holds the store through cancellation, grace, hold and pause; only verified expiration releases it',async()=>{
 const started=Date.now()-7*86400000;
 for(const [state,expected] of [['CANCELED',true],['IN_GRACE_PERIOD',true],['ON_HOLD',false],['PAUSED',false],['EXPIRED',false]]){
  const x=setup();x.data.subscriptionState='SUBSCRIPTION_STATE_'+state;
  x.data.startTime=new Date(started).toISOString();
  if(state==='EXPIRED')x.data.lineItems[0].expiryTime=new Date(Date.now()-1000).toISOString();
  const proof=await x.verify.verifyGoogle('purchase-token');
  assert.equal(proof.active,expected);assert.equal(proof.ended,state==='EXPIRED');assert.equal(proof.purchasedAt,started);
 }
 for(const state of ['SUBSCRIPTION_STATE_EXPIRED','SUBSCRIPTION_STATE_UNSPECIFIED']){
  const x=setup();x.data.subscriptionState=state;
  await assert.rejects(x.verify.verifyGoogle('purchase-token'),/GOOGLE_EXPIRY|GOOGLE_SUBSCRIPTION_STATE/);
 }
});
test('test mode requires explicitly allowed restaurants; push requests require valid Google identity',async()=>{const x=setup();assert.doesNotThrow(()=>x.verify.assertTestRestaurant('test','allowed'));assert.throws(()=>x.verify.assertTestRestaurant('test','live-restaurant'));await assert.rejects(x.verify.verifyGooglePush(null));await assert.rejects(x.verify.verifyGooglePush('Bearer forged'));});
test('stored Play test receipts can be reverified in their original environment after a production launch',async()=>{
 const x=setup();x.data.testPurchase={};x.data.subscriptionState='SUBSCRIPTION_STATE_EXPIRED';
 x.data.lineItems[0].expiryTime=new Date(Date.now()-1000).toISOString();
 await assert.rejects(x.verify.verifyStore('google_play','known-token'),{code:'STORE_PLAY_TEST_PURCHASE',status:409});
 const old=await x.verify.verifyStore('google_play','known-token',undefined,'test');
 assert.equal(old.mode,'test');assert.equal(old.ended,true);assert.equal(old.acknowledge,undefined);
 delete x.data.testPurchase;
 await assert.rejects(x.verify.verifyStore('google_play','known-token',undefined,'test'),/GOOGLE_ENVIRONMENT/);
});
test('real Apple verifier rejects unsigned and malformed purchase proofs',async()=>{const x=setup();await assert.rejects(x.verify.appleVerifier('test').verifyAndDecodeTransaction('not-a-signed-transaction'));await assert.rejects(x.verify.appleVerifier('test').verifyAndDecodeNotification('eyJhbGciOiJub25lIn0.e30.'));});

test('85-location Google purchase derives capacity from the verified catalog product',async()=>{const x=setup();x.data.lineItems[0].productId='unomesa_branches_85';const p=await x.verify.verifyGoogle('token');assert.equal(p.branches,85);assert.equal(p.plan,'advanced');});
function googleDowngrade() {
 const x=setup();
 const paidItem=x.data.lineItems[0];
 Object.assign(paidItem,{
  productId:'unomesa_branches_85',
  deferredItemReplacement:{productId:'multiple_locations'},
  autoRenewingPlan:{autoRenewEnabled:false},
 });
 const futureItem={productId:'multiple_locations',offerDetails:{basePlanId:'2-branches'}};
 x.data.lineItems.push(futureItem);
 return {x,paidItem,futureItem};
}

test('verified Play schedule shows a known future product without granting its capacity until renewal',async()=>{
 const {x,paidItem,futureItem}=googleDowngrade();
 let p=await x.verify.verifyGoogle('token');
 assert.equal(p.product,'unomesa_branches_85');
 assert.equal(p.branches,85);
 assert.equal(p.cancel,false);
 assert.equal(p.scheduledProductId,'multiple_locations');
 paidItem.expiryTime=new Date(Date.now()-1000).toISOString();
 delete paidItem.deferredItemReplacement;
 Object.assign(futureItem,{expiryTime:future,autoRenewingPlan:{autoRenewEnabled:true}});
 p=await x.verify.verifyGoogle('token');
 assert.equal(p.branches,2);
 assert.equal(p.product,'multiple_locations');
 assert.equal(p.scheduledProductId,undefined);
});

test('unverified future offers and cancellation do not masquerade as scheduled Google downgrades',async()=>{
 for(const modify of [
  ({x})=>{x.data.lineItems.pop();},
  ({futureItem})=>{futureItem.offerDetails.basePlanId='unknown';},
  ({paidItem,futureItem})=>{paidItem.deferredItemReplacement.productId=futureItem.productId='unknown';},
  ({paidItem})=>{delete paidItem.deferredItemReplacement;},
  ({x})=>{x.data.subscriptionState='SUBSCRIPTION_STATE_CANCELED';},
 ]){
  const fixture=googleDowngrade();modify(fixture);
  const p=await fixture.x.verify.verifyGoogle('token');
  assert.equal(p.scheduledProductId,undefined);
  assert.equal(p.branches,85);
  assert.equal(p.active,true);
  if(fixture.x.data.subscriptionState==='SUBSCRIPTION_STATE_CANCELED')assert.equal(p.cancel,true);
 }
});

for(const capacity of [2,3,4,5])test(`grouped Google purchase verifies ${capacity} locations from its exact base plan`,async()=>{
 const x=setup();Object.assign(x.data.lineItems[0],{productId:'multiple_locations',offerDetails:{basePlanId:capacity+'-branches'}});
 const p=await x.verify.verifyGoogle('grouped-token');assert.equal(p.product,'multiple_locations');assert.equal(p.branches,capacity);assert.equal(p.plan,'advanced');assert.equal(p.cycle,'month');
});
test('grouped Google receipts cannot grant capacity without a recognized base plan',async()=>{
 for(const basePlanId of [undefined,'monthly','annual','6-branches']){
  const x=setup();Object.assign(x.data.lineItems[0],{productId:'multiple_locations',offerDetails:{basePlanId}});
  await assert.rejects(x.verify.verifyGoogle('grouped-token'),/STORE_PRODUCT_NOT_ALLOWED/);assert.equal(x.acks,0);
 }
});
test('grouped replacements follow verified base plan changes on the same token',async()=>{
 const x=setup();Object.assign(x.data.lineItems[0],{productId:'multiple_locations',offerDetails:{basePlanId:'5-branches'}});
 assert.equal((await x.verify.verifyGoogle('same-token')).branches,5);
 x.data.lineItems[0].offerDetails.basePlanId='2-branches';assert.equal((await x.verify.verifyGoogle('same-token')).branches,2);
});
