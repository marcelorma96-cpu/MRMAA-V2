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
test('only a current owner, exact terminal source and deliberate live destination can switch providers',async()=>{
 for(const prior of ['apple','google_play','lemon_squeezy'])for(const target of ['apple','google_play','lemon_squeezy']){
  if(prior===target)continue;
  const f=fixture(prior);
  const reservation=await f.run(target);
  assert.equal(f.state.writes.length,1);
  const {name,args}=f.state.writes[0];
  assert.equal(name,target==='lemon_squeezy'?'v2_billing_switch_checkout':'v2_billing_switch_mobile');
  assert.equal(args.p_old_provider,prior);assert.equal(args.p_old_external,'original');assert.equal(args.p_lease,'held-lease');
  assert.equal(reservation?.accountToken,target==='lemon_squeezy'?undefined:token);
 }
 for(const override of [{active:true},{ended:false},{until:periodEnd},{accountToken:'other-tenant'},{external:'foreign'},{mode:'test'}]){
  const f=fixture();Object.assign(f.state.proof,override);
  await assert.rejects(f.run('google_play'),e=>e.code==='STORE_OTHER_PROVIDER');assert.equal(f.state.writes.length,0);
 }
 const f=fixture();f.state.source.owner_id='other';
 await assert.rejects(f.run('google_play'),e=>e.code==='STORE_OTHER_PROVIDER');assert.deepEqual(f.state.signedCalls,[]);
 const changed=fixture();await assert.rejects(changed.run('google_play','live',{...changed.state.source,external_subscription_id:'stale'}),e=>e.code==='STORE_BUSY');
 const unavailable=fixture('lemon_squeezy');unavailable.state.lemonEnded=false;
 await assert.rejects(unavailable.run('apple'),e=>e.code==='STORE_OTHER_PROVIDER');
});
test('old Play test receipts can move to real billing only with exact terminal proof; other historical test stays isolated',async()=>{
 for(const target of ['apple','google_play','lemon_squeezy']){
  const f=fixture('google_play','test');
  await f.run(target);assert.deepEqual(f.state.signedCalls,['google_play']);
  assert.equal(f.state.writes[0].args.p_old_mode,'test');assert.equal(f.state.writes[0].args.p_mode,'live');
 }
 const archived=fixture('google_play','test');archived.state.row.is_ended=true;
 await archived.run('apple');assert.deepEqual(archived.state.signedCalls,[]);
 for(const binding of ['apple','lemon_squeezy']){
  const f=fixture(binding,'test');await assert.rejects(f.run('google_play'),e=>e.code==='STORE_OTHER_PROVIDER');
  assert.equal(f.state.writes.length,0);
 }
 const live=fixture();await assert.rejects(live.run('google_play','test'));assert.equal(live.state.writes.length,0);
});
test('unsettled native handoffs cannot be switched or retried; cancelled handoffs can reopen with a new epoch',async()=>{
 const f=fixture('google_play');
 Object.assign(f.state.source,{external_subscription_id:null,switch_started_at:expiry,switch_armed_at:expiry,switch_pending_at:expiry});
 for(const target of ['google_play','apple','lemon_squeezy']){
  await assert.rejects(f.run(target),e=>e.code==='STORE_PENDING');assert.equal(f.state.writes.length,0);
 }
 f.state.source.switch_pending_at=null;await assert.rejects(f.run('apple'),e=>e.code==='STORE_PENDING');
 await f.run('google_play');assert.equal(f.state.writes.length,1);
 f.state.source.switch_released_at=expiry;await f.run('google_play');
 assert.equal(f.state.writes[0].args.p_old_external,null);assert.equal(f.state.writes[0].args.p_old_provider,'google_play');
 const web=fixture('lemon_squeezy');Object.assign(web.state.source,{external_subscription_id:null,switch_started_at:expiry});
 assert.equal(await web.run('lemon_squeezy'),undefined);assert.equal(web.state.writes.length,0);
});
