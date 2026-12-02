const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const compile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup(overrides={},restaurantId='test-restaurant',account=null) {
 const env={APPLE_BILLING_MODE:'live',APPLE_BILLING_ENABLED:'true',STORE_TEST_RESTAURANT_IDS:'test-restaurant',APPLE_PRIVATE_KEY:'PRIVATE-KEY-MUST-NOT-LEAK',APPLE_KEY_ID:'KEY-ID-MUST-NOT-LEAK',APPLE_ISSUER_ID:'ISSUER-MUST-NOT-LEAK',APPLE_APP_ID:'123456789',GOOGLE_PLAY_BILLING_MODE:'live',GOOGLE_PLAY_BILLING_ENABLED:'true',GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:'{"private_key":"GOOGLE-MUST-NOT-LEAK"}',...overrides};
 const logs=[],writes=[];let activeAttempt=null;
 class BillingError extends Error {constructor(message,status=400,code='BILLING_ERROR'){super(message);this.status=status;this.code=code;}}
 const admin={from(){const q={select(){return q;},eq(){return q;},in:async()=>({count:1,error:null}),maybeSingle:async()=>({data:account,error:null})};return q;},rpc:async(name,args)=>{writes.push({name,args});
   if(name==='v2_apple_open_intent')activeAttempt=args.p_attempt;
   if(name==='v2_apple_release_intent'){
    const released=!!activeAttempt&&activeAttempt===args.p_attempt;
    if(released)activeAttempt=null;
    return {data:released,error:null};
   }
   return {data:'account-token',error:null};
  }};
 const cache={},stubs={
  './branch-server':{assertBranchDowngrade:async()=>{}},
  './billing-server':{BillingError,requestBody:async r=>r.body,billingContext:async()=>({admin,client:{rpc:async()=>({data:false,error:null})},user:{id:'owner'},restaurant:{id:restaurantId}}),strictRateLimit:async()=>{},acquireBilling:async()=>({lease_token:'lease'}),releaseBilling:async()=>{}},
  './server-scale':{},
 };
 function load(file) {
  file=path.resolve(file);if(cache[file])return cache[file];const out={};cache[file]=out;
  vm.runInNewContext(compile(fs.readFileSync(file,'utf8')),{exports:out,require:id=>id in stubs?stubs[id]:id.startsWith('.')?load(path.resolve(path.dirname(file),id+'.ts')):require(id),process:{env,cwd:process.cwd},Buffer,Date,console:{error:(...args)=>logs.push(args)}});return out;
 }
 const verification=load('lib/store-verification.ts'),server=load('lib/store-billing-server.ts');
 return {env,logs,writes,verification,async request(action='prepare',provider='apple',extra={}){const response=await server.storeAction({body:{action,provider,plan:'basic',cycle:'month',branches:1,restaurant_id:restaurantId,...extra}});return {status:response.status,body:await response.json()};}};
}

for(const [name,reference] of [
 ['APPLE_PRIVATE_KEY','UM-S03'],['APPLE_KEY_ID','UM-S04'],['APPLE_ISSUER_ID','UM-S05'],
])test(`missing ${name} is identifiable before preparing any purchase`,async()=>{
 const f=setup({[name]:undefined}),r=await f.request();assert.equal(r.status,503);assert.equal(r.body.code,'STORE_NOT_CONFIGURED');assert.match(r.body.error,new RegExp(reference));assert.equal(f.writes.length,0);
 assert.equal(f.logs.length,1);assert.equal(f.logs[0][1].setting,name);assert.equal(f.logs[0][1].reason,'missing');
 const output=JSON.stringify({logs:f.logs,response:r});for(const secret of ['PRIVATE-KEY-MUST-NOT-LEAK','KEY-ID-MUST-NOT-LEAK','ISSUER-MUST-NOT-LEAK','GOOGLE-MUST-NOT-LEAK','test-restaurant'])assert.equal(output.includes(secret),false);
 assert.equal(r.body.error.includes(name),false);
});
test('production verification requires a numeric App Store app ID before opening checkout',async()=>{
 for(const value of [undefined,'','com.unomesa.app','0']){
  const f=setup({APPLE_APP_ID:value}),r=await f.request();
  assert.equal(r.status,503);assert.match(r.body.error,/UM-S06/);assert.equal(f.writes.length,0);
 }
});
test('public Apple deployment defaults to live and rejects global test and unrecognized modes',async()=>{
 for(const value of [undefined,'live',' live\n']){
  const f=setup({APPLE_BILLING_MODE:value,APPLE_BILLING_ENABLED:'true\n',STORE_TEST_RESTAURANT_IDS:undefined});
  assert.equal((await f.request()).status,200);assert.equal(f.writes[0].name,'v2_apple_open_intent');
  assert.equal(Object.hasOwn(f.writes[0].args,'p_mode'),false);
 }
 for(const value of ['test','sandbox','unrecognized']){
  const f=setup({APPLE_BILLING_MODE:value}),r=await f.request();
  assert.equal(r.status,503);assert.match(r.body.error,/UM-S01/);assert.equal(f.writes.length,0);
 }
});
test('blank credentials are diagnosed and key contents are preserved unchanged',async()=>{
 const blank=setup({APPLE_PRIVATE_KEY:' \n\t'});assert.match((await blank.request()).body.error,/UM-S03/);assert.equal(blank.writes.length,0);
 const pem='-----BEGIN PRIVATE KEY-----\n  ORIGINAL\n-----END PRIVATE KEY-----\n',f=setup({APPLE_PRIVATE_KEY:pem});assert.equal(f.verification.setting('APPLE_PRIVATE_KEY'),pem);assert.deepEqual(f.logs,[]);
});
test('catalog stays accessible without payment settings; this never starts a purchase',async()=>{
 const f=setup();for(const key of Object.keys(f.env))delete f.env[key];const r=await f.request('catalog');assert.equal(r.status,200);assert.equal(r.body.products.length,6);assert.deepEqual(f.writes,[]);assert.deepEqual(f.logs,[]);
});
test('disabled Apple purchases cannot open the payment sheet',async()=>{
 const f=setup({APPLE_BILLING_ENABLED:'false'}),r=await f.request();
 assert.equal(r.status,503);assert.equal(f.writes.length,0);assert.doesNotMatch(r.body.error,/UM-S02/);
});
test('Google diagnoses its own mode and credentials, without requiring Apple settings',async()=>{
 for(const [key,reference] of [['GOOGLE_PLAY_BILLING_MODE','UM-S07'],['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON','UM-S08']]){
  const f=setup({[key]:undefined}),r=await f.request('prepare','google_play');assert.equal(r.status,503);assert.match(r.body.error,new RegExp(reference));assert.equal(f.writes.length,0);
 }
 const f=setup();for(const key of Object.keys(f.env))if(key.startsWith('APPLE_'))delete f.env[key];assert.equal((await f.request('prepare','google_play')).status,200);
});


test('Apple never binds an environment at prepare, even for an old test account or a new unlisted restaurant',async()=>{
 const old='b343b8cd-3b00-4c93-9aa5-ef1921b17c92';
 const fresh='1538dccd-7287-4f31-97ef-04d319a86b72';
 const env={APPLE_SANDBOX_RESTAURANT_IDS:old,STORE_TEST_RESTAURANT_IDS:undefined};
 for(const [restaurant,binding] of [[old,null],[fresh,null],[old,{provider:'apple',mode:'test'}],[old,{provider:'apple',mode:'live'}]]){
  const f=setup(env,restaurant,binding);assert.equal((await f.request()).status,200);
  assert.equal(f.writes.length,1);assert.equal(f.writes[0].name,'v2_apple_open_intent');
  const {p_attempt,...params}=f.writes[0].args;assert.match(p_attempt,/^[0-9a-f-]{36}$/);
  assert.deepEqual(params,{p_restaurant:restaurant,p_owner:'owner',p_lease:'lease'});
 }
 const play=setup(env,old);assert.equal((await play.request('prepare','google_play')).status,200);
 assert.equal(play.writes[0].name,'v2_store_prepare');assert.equal(play.writes[0].args.p_mode,'live');
});
test('Google Play’s optional test configuration still requires an authorized restaurant',async()=>{
 const env={GOOGLE_PLAY_BILLING_MODE:'test',STORE_TEST_RESTAURANT_IDS:'different-restaurant'};
 const blocked=setup(env),response=await blocked.request('prepare','google_play');
 assert.equal(response.status,403);assert.equal(response.body.code,'STORE_TEST_RESTAURANT');assert.equal(blocked.writes.length,0);
 const missing=setup({...env,STORE_TEST_RESTAURANT_IDS:undefined});assert.match((await missing.request('prepare','google_play')).body.error,/UM-S02/);assert.equal(missing.writes.length,0);
});

test('Apple cancellation releases only the exact checkout attempt belonging to the signed-in owner',async()=>{
 const f=setup(),first=await f.request();
 assert.equal(first.status,200);assert.equal(first.body.attempt,f.writes[0].args.p_attempt);
 const invalid=await f.request('release_intent','apple',{attempt:'invalid'});
 assert.equal(invalid.status,400);assert.equal(f.writes.length,1);
 const newer=await f.request();assert.equal(newer.status,200);assert.notEqual(newer.body.attempt,first.body.attempt);
 const stale=await f.request('release_intent','apple',{attempt:first.body.attempt});
 assert.equal(stale.status,200);assert.equal(stale.body.released,false);
 const released=await f.request('release_intent','apple',{attempt:newer.body.attempt});
 assert.equal(released.status,200);assert.equal(released.body.released,true);
 const finalCall=f.writes.at(-1);assert.equal(finalCall.name,'v2_apple_release_intent');
 assert.equal(finalCall.args.p_lease,'lease');assert.equal(finalCall.args.p_restaurant,'test-restaurant');assert.equal(finalCall.args.p_owner,'owner');assert.equal(finalCall.args.p_attempt,newer.body.attempt);
 const repeated=await f.request('release_intent','apple',{attempt:newer.body.attempt});assert.equal(repeated.body.released,false);
});
