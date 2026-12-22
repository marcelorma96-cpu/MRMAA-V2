const {test} = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/load-ts.cjs');
class BillingError extends Error {
 constructor(message,status,code){super(message);this.status=status;this.code=code;}
}
const rid='restaurant', owner='owner', token='tenant-token', expiry='2020-01-01T00:00:00.000Z';
const periodEnd=new Date(Date.now()+86400000).toISOString();
function fixture(prior='apple',mode='live') {
 const state={
  source:{owner_id:owner,mode,provider:prior,external_subscription_id:'original',external_customer_id:'customer'},
  row:{purchase_reference:'stored-receipt',is_ended:false,verified_until:expiry},identity:{account_token:token},
  proof:{provider:prior,mode,external:'original',accountToken:token,ended:true,active:false,until:expiry},lemonEnded:true,
  signedCalls:[],writes:[],
 };
 const admin={
  from(table){
   const filters={};
   return {select(){return this;},eq(k,v){filters[k]=v;return this;},async maybeSingle(){
    assert.equal(filters.restaurant_id,rid);
    if(table==='v2_payment_accounts')return {data:state.source};
    if(table==='v2_store_identity')return {data:state.identity};
    assert.equal(table,'v2_store_purchases');
    assert.deepEqual(filters,{restaurant_id:rid,provider:state.source.provider,mode:state.source.mode,external_id:state.source.external_subscription_id});
    return {data:state.row};
   }};
  },
  async rpc(name,args){
   if(name==='v2_management_provider')return {data:state.management??state.source.provider};
   state.writes.push({name,args});
   return name==='v2_billing_switch_mobile'?{data:{accountToken:token,switchStartedAt:periodEnd}}:{data:true};
  }
 };
 const {prepareProviderSwitch}=load('lib/billing-recontract.ts',{
  './billing-server':{BillingError},
  './billing-lemon-terminal':{async confirmLemonEnded(client,root,binding){assert.equal(client,admin);assert.equal(root,rid);assert.equal(binding,state.source);return state.lemonEnded;}},
  './store-verification':{async verifyStore(provider,reference,binding,environment,appleCurrentBinding){
   assert.equal(reference,'stored-receipt');assert.equal(provider,state.source.provider);
   assert.equal(environment,state.source.mode);assert.equal(await binding(environment,'original'),token);
   assert.equal(await binding(environment,'another'),undefined);
   if(provider==='apple') {
    assert.equal(await appleCurrentBinding(environment,'original'),token);
    assert.equal(await appleCurrentBinding(environment==='test'?'live':'test','original'),undefined);
    assert.equal(await appleCurrentBinding(environment,'different-original'),undefined);
   } else assert.equal(appleCurrentBinding,undefined);
   state.signedCalls.push(provider);return state.proof;
  }}
 });
 return {state,run:(target,targetMode='live',snapshot=state.source)=>prepareProviderSwitch(admin,rid,owner,'held-lease',target,targetMode,snapshot,'new-intent')};
}
test('purchases and renewals stay with the same provider after expiration or cancellation',async()=>{
 for(const prior of ['apple','google_play','lemon_squeezy']){
  const same=fixture(prior);
  await same.run(prior);
  assert.deepEqual(same.state.writes,[]);
  for(const target of ['apple','google_play','lemon_squeezy'].filter(provider=>provider!==prior)){
   for(const ended of [true,false]){
    const f=fixture(prior);f.state.proof.ended=ended;f.state.lemonEnded=ended;
    await assert.rejects(f.run(target),e=>e.code==='STORE_OTHER_PROVIDER');
    assert.deepEqual(f.state.writes,[]);assert.deepEqual(f.state.signedCalls,[]);
   }
  }
 }
 const fresh=fixture();fresh.state.source=null;
 await fresh.run('apple');assert.deepEqual(fresh.state.writes,[]);
 const f=fixture();f.state.source.owner_id='other';
 await assert.rejects(f.run('apple'),e=>e.code==='STORE_OTHER_PROVIDER');
 const changed=fixture();
 await assert.rejects(changed.run('google_play','live',{...changed.state.source,external_subscription_id:'stale'}),e=>e.code==='STORE_BUSY');
});
test('old Play test receipts can move to live Play only after exact terminal proof',async()=>{
 const f=fixture('google_play','test');
 await f.run('google_play');assert.deepEqual(f.state.signedCalls,['google_play']);
 assert.equal(f.state.writes[0].args.p_old_mode,'test');assert.equal(f.state.writes[0].args.p_mode,'live');
 const archived=fixture('google_play','test');archived.state.row.is_ended=true;
 await archived.run('google_play');assert.deepEqual(archived.state.signedCalls,[]);
 for(const override of [{active:true},{ended:false},{until:periodEnd},{accountToken:'other-tenant'},{external:'foreign'},{mode:'live'}]){
  const rejected=fixture('google_play','test');Object.assign(rejected.state.proof,override);
  await assert.rejects(rejected.run('google_play'),e=>e.code==='STORE_OTHER_PROVIDER');assert.deepEqual(rejected.state.writes,[]);
 }
 for(const target of ['apple','lemon_squeezy']){
  const rejected=fixture('google_play','test');
  await assert.rejects(rejected.run(target),e=>e.code==='STORE_OTHER_PROVIDER');assert.deepEqual(rejected.state.writes,[]);
 }
});
test('an unconfirmed legacy handoff keeps the verified prior merchant and retains the pending payment guard',async()=>{
 const f=fixture('google_play');
 Object.assign(f.state.source,{external_subscription_id:null,switch_started_at:expiry,switch_armed_at:expiry,switch_pending_at:expiry});
 f.state.management='lemon_squeezy';
 await assert.rejects(f.run('lemon_squeezy'),e=>e.code==='STORE_PENDING');
 for(const target of ['apple','google_play'])await assert.rejects(f.run(target),e=>e.code==='STORE_OTHER_PROVIDER');
 assert.deepEqual(f.state.writes,[]);
 f.state.source.switch_pending_at=null;
 await assert.rejects(f.run('lemon_squeezy'),e=>e.code==='STORE_PENDING');
 f.state.source.switch_released_at=expiry;await f.run('lemon_squeezy');
 assert.equal(f.state.writes.length,1);assert.equal(f.state.writes[0].args.p_old_external,null);
 assert.equal(f.state.writes[0].args.p_old_provider,'google_play');assert.equal(f.state.writes[0].args.p_provider,'lemon_squeezy');
 const same=fixture('apple');
 Object.assign(same.state.source,{external_subscription_id:null,switch_started_at:expiry,switch_released_at:expiry});
 await same.run('apple');assert.equal(same.state.writes[0].name,'v2_billing_switch_mobile');
 const web=fixture('lemon_squeezy');Object.assign(web.state.source,{external_subscription_id:null,switch_started_at:expiry});
 assert.equal(await web.run('lemon_squeezy'),undefined);assert.equal(web.state.writes.length,0);
});
