const {test}=require('node:test');
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync('lib/apple-store-session.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const messages=require('./helpers/load-ts.cjs')('lib/store-billing-message.ts');
const state={verified:true,provider:'apple',mode:'test',plan:'basic',cycle:'month',status:'active',branches:1,ends_at:'2099-01-01',cancel_at_period_end:false,can_checkout:false,productId:'com.unomesa.basic.month'};
function fixture({device='apple',version=2,identity,local,status,deviceProof,restore}={}){
 const calls=[],out={},win=new EventTarget(),doc=new EventTarget();doc.visibilityState='visible';win.__unomesaNativeBilling=1;if(version>=2)win.__unomesaAppleCurrentPurchase=1;
 const fetch=async(url,options)=>{
  const {action,reference,restaurant_id,provider,deviceProof:sentProof}=JSON.parse(options.body);
  assert.equal(sentProof,action==='status'?(typeof deviceProof==='function'?deviceProof(reference):deviceProof):undefined);
  const token=options.headers.Authorization; calls.push([action,restaurant_id,token,reference]);
  assert.equal(provider,'apple');assert.equal(url,'/api/billing/store');
  let payload=action==='identity'?{accountToken:identity?await identity(restaurant_id):'owner-bind'}:await(status||(()=>state))(reference,restaurant_id);
  return {ok:!payload?.code,status:payload?.code?503:200,json:async()=>payload};
 };
 const native=async(action,args)=>{
  calls.push([action,args]);if(action==='finish')return {};
  if(action==='restore'){assert.ok(restore,'unexpected interactive sync');return await restore(args.accountToken);}
  assert.equal(action,'current');return await(local||(()=>({reference:'100'})))(args.accountToken);
 };
 const imports={'./store-native':{nativeStore:()=>device,storeRequest:native,supportsAppleDeviceProof:()=>device==='apple'&&version>=2,deviceSandboxEvidence:async(id)=>({deviceProof:typeof deviceProof==='function'?deviceProof(id):deviceProof})},'./store-billing-message':messages};
 vm.runInNewContext(code,{exports:out,require:k=>imports[k],window:win,document:doc,Event,fetch,AbortSignal,Date,setTimeout});
 return {out,win,doc,calls,read:(restaurantId='one',accessToken='session1')=>out.readAppleStoreState({restaurantId,accessToken})};
}
const missing={code:'STORE_APPLE_LOOKUP',error:'UM-AP-LOOKUP'};
test('a status lookup can recover a replacement receipt once without reopening checkout',async()=>{
 let n=0;
 const f=fixture({local:token=>{assert.equal(token,'owner-bind');return ++n===1?{reference:'100',unfinished:false}:{reference:'101',unfinished:true};},
   deviceProof:id=>'proof-'+id,status:id=>id==='100'?missing:state});
 const [a,b]=await Promise.all([f.read(),f.read()]);
 assert.equal(a.reference,'101');assert.equal(b.reference,'101');
 assert.deepEqual(f.calls.map(c=>c[0]),['identity','current','status','current','status','finish']);
 assert.deepEqual(f.calls.filter(c=>c[0]==='status').map(c=>c[3]),['100','101']);
 assert.equal(f.calls.at(-1)[1].reference,'101');
});
test('unchanged, absent or invalid StoreKit history keeps the original lookup warning and never finishes',async()=>{
 for(const next of [{reference:'100'},{},{reference:'bad'},null]){
  let n=0;
  const f=fixture({local:()=>{if(++n===1)return {reference:'100',unfinished:false};if(!next)throw new Error('unavailable');return next;},status:()=>missing});
  await assert.rejects(f.read(),{code:missing.code});
  await assert.rejects(f.read(),{code:missing.code});
  assert.deepEqual(f.calls.map(c=>c[0]),['identity','current','status','current']);
 }
});
test('replacement lookup is bounded and never retries unfinished receipts or ownership errors',async()=>{
 for(const [unfinished,code,count] of [[false,missing.code,2],[true,missing.code,1],[undefined,missing.code,1],[false,'STORE_ACCOUNT_MISMATCH',1],[false,'STORE_APPLE_SERVICE_AUTH',1]]){
  let n=0;
  const f=fixture({local:()=>({reference:String(++n),unfinished}),status:()=>({code})});
  await assert.rejects(f.read(),{code});
  assert.equal(n,count);
  assert.deepEqual(f.calls.map(c=>c[0]),['identity',...Array(count).fill(['current','status']).flat()]);
 }
});
test('a confirmed purchase wins over a slow replacement read',async()=>{
 let n=0,start,complete;
 const started=new Promise(resolve=>{start=resolve;}),hold=new Promise(resolve=>{complete=resolve;});
 const f=fixture({local:async()=>{if(++n===1)return {reference:'100',unfinished:false};start();await hold;return {reference:'101',unfinished:true};},status:()=>missing});
 const pending=f.read();await started;
 f.out.rememberAppleStoreState({restaurantId:'one',accessToken:'session1'},{...state,reference:'102'});
 complete();assert.equal((await pending).reference,'102');await new Promise(setImmediate);
 assert.deepEqual(f.calls.map(c=>c[0]),['identity','current','status','current']);
});
test('ordinary iOS registration loads the real account without a StoreKit receipt or billing write',async()=>{
 const f=fixture({identity:()=>null});
 assert.equal(await f.read(),null);assert.deepEqual(f.calls.map(c=>c[0]),['identity']);
});
test('a public installation with previous sandbox history only in the database stays real',async()=>{
 const f=fixture({local:()=>({})});
 assert.equal(await f.read(),null);assert.deepEqual(f.calls.map(c=>c[0]),['identity','current']);
});
test('a sandbox owner reads only their token and gets a plan only after independent server verification',async()=>{
 const f=fixture({local:token=>{assert.equal(token,'owner-bind');return {reference:'100',unfinished:true};}});
 const [a,b]=await Promise.all([f.read(),f.read()]);assert.equal(a.mode,'test');assert.equal(b.reference,'100');
 assert.deepEqual(f.calls.map(c=>c[0]),['identity','current','status','finish']);
 assert.equal(f.calls[2][3],'100');assert.deepEqual(f.calls.at(-1)[1].reference,'100');
 f.win.dispatchEvent(new Event('unomesa:store-updated'));await f.read();assert.equal(f.calls.length,8);
});
test('a different login for the same restaurant cannot reuse cached payment evidence',async()=>{
 const f=fixture({status:()=>({...state,mode:'live'})});await f.read();
 assert.equal((await f.read('one','session2')).mode,'live');await f.read('two','session2');
 assert.deepEqual(f.calls.filter(c=>c[0]==='status').map(c=>c.slice(1,3)),[
   ['one','Bearer session1'],['one','Bearer session2'],['two','Bearer session2']]);
});
test('unverified, mismatched or superseded server answers never finish a transaction',async()=>{
 for(const invalid of [{verified:false},{...state,provider:'google_play'},{...state,ends_at:null},{...state,mode:'Sandbox'}]){
  const f=fixture({local:()=>({reference:'100',unfinished:true}),status:()=>invalid});
  assert.equal(await f.read(),null);assert.ok(!f.calls.some(c=>c[0]==='finish'));
 }
});
test('legacy iOS, Android and web do not run native sandbox receipt discovery',async()=>{
 for(const options of [{version:1},{device:'google_play'},{device:null}]){
  const f=fixture(options);assert.equal(await f.read(),null);assert.equal(f.calls.length,0);
 }
});

test('background failures are shared while explicit retry can recover immediately',async()=>{
 let fail=true;
 const f=fixture({status:()=>{if(fail)throw new Error('verification delayed');return state;}});
 await assert.rejects(f.read(),/verification delayed/);
 await assert.rejects(f.read(),/verification delayed/);
 assert.equal(f.calls.filter(c=>c[0]==='status').length,1);
 fail=false;f.out.invalidateAppleStoreState();
 assert.equal((await f.read()).reference,'100');
 assert.equal(f.calls.filter(c=>c[0]==='status').length,2);
});

test('a confirmed purchase supersedes an earlier store read for the same login, including a delayed error', async () => {
 for (const delayed of ['expired', 'error']) {
  let start, complete;
  const entered = new Promise(resolve => { start = resolve; });
  const gate = new Promise(resolve => { complete = resolve; });
  const f = fixture({status: async () => {
   start();
   await gate;
   if (delayed === 'error') throw new Error('older request failed');
   return {...state, status:'cancelled', can_checkout:true};
  }});
  const pending = [f.read(), f.read()];
  await entered;
  const purchase = {...state, reference:'101'};
  f.out.rememberAppleStoreState({restaurantId:'one', accessToken:'session1'}, purchase);
  assert.deepEqual(await Promise.all(pending), [purchase, purchase]);
  complete();
  assert.equal(await f.read(), purchase);
 }
});

test('knowledge of a different restaurant or login never resolves a pending store read', async () => {
 for (const scope of [{restaurantId:'two', accessToken:'session1'}, {restaurantId:'one', accessToken:'session2'}]) {
  let start, complete;
  const entered = new Promise(resolve => { start = resolve; });
  const gate = new Promise(resolve => { complete = resolve; });
  const f = fixture({status: async () => {start(); await gate; return state;}});
  const pending = f.read();
  await entered;
  f.out.rememberAppleStoreState(scope, {...state, reference:'999'});
  complete();
  assert.equal((await pending).reference, '100');
 }
});

test('a burst of StoreKit updates refreshes account consumers once',async()=>{
 const f=fixture();let billing=0,panel=0;
 f.win.addEventListener('mrmaa:billing-updated',()=>billing++);
 f.win.addEventListener('unomesa:apple-state-changed',()=>panel++);
 for(let i=0;i<8;i++)f.win.dispatchEvent(new Event('unomesa:store-updated'));
 await new Promise(resolve=>setTimeout(resolve,200));
 assert.equal(billing,1);assert.equal(panel,1);
});

test('a StoreKit update during status verification queues one fresh scoped read behind the first request',async()=>{
 let release, started, active=0, peak=0, reads=0;
 const entered=new Promise(resolve=>{started=resolve;});
 const gate=new Promise(resolve=>{release=resolve;});
 const f=fixture({
  local:()=>({reference:String(100 + ++reads)}),
  status:async reference=>{
   active++;peak=Math.max(peak,active);
   if(reference==='101'){started();await gate;}
   active--;return state;
  }
 });
 const first=f.read();await entered;
 f.win.dispatchEvent(new Event('unomesa:store-updated'));
 const second=f.read(),third=f.read();
 await new Promise(setImmediate);
 release();
 const results=await Promise.all([first,second,third]);
 assert.equal(peak,1,'two status calls must never contend for the same billing lease');
 assert.deepEqual(results.map(s=>s.reference),['101','102','102']);
 assert.equal(reads,2);
});

test('session renewal forwards device evidence only with its StoreKit reference',async()=>{
 const f=fixture({deviceProof:'signed-by-fixture'});
 assert.equal((await f.read()).status,'active');
});

test('returning from iOS Settings reads the new StoreKit state even during the previous cache lifetime',async()=>{
 let id='100';
 const f=fixture({local:()=>({reference:id})});assert.equal((await f.read()).reference,'100');
 id='101';f.doc.visibilityState='hidden';f.doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal((await f.read()).reference,'100');
 f.doc.visibilityState='visible';f.doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal((await f.read()).reference,'101');
});

test('the previous receipt recovers a session only with matching device and server evidence for the replacement',async()=>{
 const old={...state,originalTransactionId:'55',sandboxAccessPending:true,sandboxCurrentTransactionId:'101',purchasedAt:1};
 const next={...state,originalTransactionId:'55',sandboxAccessUntil:'2099-01-01',purchasedAt:2};
 const f=fixture({local:()=>({reference:'100',unfinished:true}),deviceProof:id=>'signed-'+id,status:id=>id==='100'?old:next});
 const result=await f.read();
 assert.equal(result.reference,'100');assert.equal(result.purchasedAt,1);assert.equal(result.sandboxAccessUntil,next.sandboxAccessUntil);
 assert.equal(result.finishSubmittedTransaction,false);assert.equal(f.calls.some(c=>c[0]==='finish'),false);
 assert.deepEqual(f.calls.filter(c=>c[0]==='status').map(c=>c.slice(1)),[['one','Bearer session1','100'],['one','Bearer session1','101']]);
 for(const update of [{mode:'live'},{originalTransactionId:'56'},{productId:'com.unomesa.advanced.month'},
                      {sandboxAccessPending:true,sandboxCurrentTransactionId:'103'},{status:'cancelled'}]){
  const blocked=fixture({local:()=>({reference:'100'}),deviceProof:'signed',status:id=>id==='100'?old:{...next,...update}});
  const read=await blocked.read();
  assert.equal(read.sandboxAccessUntil,undefined);assert.equal(read.sandboxAccessPending,true);
  assert.equal(blocked.calls.filter(c=>c[0]==='status').length,2);
 }
 const missing=fixture({deviceProof:id=>id==='100'?'old':undefined,status:()=>old});
 assert.equal((await missing.read()).sandboxAccessUntil,undefined);assert.equal(missing.calls.filter(c=>c[0]==='status').length,1);
});


test('recovered StoreKit transactions use renewal preferences from the confirming status response', async () => {
 for (const cancelled of [false, true]) {
  const old = {...state, originalTransactionId:'55', sandboxAccessPending:true, sandboxCurrentTransactionId:'101',
   cancel_at_period_end:!cancelled, scheduledProductId:cancelled ? 'com.unomesa.advanced.month' : undefined};
  const latest = {...state, originalTransactionId:'55', sandboxAccessUntil:'2099-01-01', cancel_at_period_end:cancelled,
   scheduledProductId:cancelled ? undefined : 'com.unomesa.intermediate.month'};
  const f=fixture({deviceProof:id=>'signed-'+id, status:id=>id==='100'?old:latest});
  const recovered = await f.read();
  assert.equal(recovered.cancel_at_period_end, latest.cancel_at_period_end);
  assert.equal(recovered.scheduledProductId, latest.scheduledProductId);
  assert.equal(recovered.finishSubmittedTransaction, false);
 }
});

test('explicit verification recovers an Advanced upgrade on the installed build when StoreKit needs one sync', async () => {
 let synced=false, release;
 const hold=new Promise(resolve=>{release=resolve;});
 const advanced={...state,productId:'com.unomesa.advanced.month',plan:'advanced',originalTransactionId:'99'};
 const waiting={...advanced,sandboxAccessPending:true,sandboxCurrentTransactionId:'102',sandboxAccessDiagnostic:'UM-AP-SESSION-RECEIPT'};
 const f=fixture({
  local:()=>({reference:'100',unfinished:true}),deviceProof:id=>id==='102'&&synced?'local-signed-advanced':undefined,
  status:id=>id==='102'?{...advanced,sandboxAccessUntil:'2098-01-01'}:waiting,
  restore:async token=>{assert.equal(token,'owner-bind');await hold;synced=true;return {purchases:[{reference:'foreign'}]};}
 });
 assert.equal((await f.read()).sandboxAccessPending,true);
 const session={restaurantId:'one',accessToken:'session1',syncDevice:true};
 const first=f.out.readAppleStoreState(session);
 const second=f.out.readAppleStoreState(session);
 await new Promise(setImmediate);
 assert.equal(f.calls.filter(c=>c[0]==='restore').length,1);
 f.win.dispatchEvent(new Event('unomesa:store-updated')); // May be delivered while sync is showing its sheet.
 const background=f.read();
 release();
 for(const result of await Promise.all([first,second,background])){
  assert.equal(result.plan,'advanced');assert.equal(result.sandboxAccessPending,false);assert.equal(result.sandboxAccessUntil,'2098-01-01');
 }
 assert.equal(f.calls.filter(c=>c[0]==='restore').length,1);
 assert.ok(!f.calls.some(c=>c[0]==='finish'||c[0]==='purchase'||c.includes('foreign')));
});

test('manual verification keeps Apple sync limited to missing device evidence', async () => {
 for(const response of [state,{...state,mode:'live',sandboxAccessPending:true},
  {...state,status:'cancelled'}, { ...state,sandboxAccessPending:true,sandboxAccessDiagnostic:'UM-AP-SESSION-ELIGIBILITY'}]){
  const f=fixture({status:()=>response});
  await f.out.readAppleStoreState({restaurantId:'one',accessToken:'session1',syncDevice:true});
  assert.equal(f.calls.some(c=>c[0]==='restore'),false);
 }
 const stillPending={...state,originalTransactionId:'100',sandboxAccessPending:true,sandboxAccessDiagnostic:'UM-AP-SESSION-DEVICE'};
 const f=fixture({status:()=>stillPending,restore:()=>{throw Error('user cancelled authentication');}});
 const result=await f.out.readAppleStoreState({restaurantId:'one',accessToken:'session1',syncDevice:true});
 assert.equal(result.sandboxAccessPending,true);
 assert.equal(result.finishSubmittedTransaction,false);
 assert.equal(f.calls.filter(c=>c[0]==='restore').length,1);
});

test('signing out during an interactive receipt refresh prevents access or finish afterward',async()=>{
 let start,release;
 const entered=new Promise(resolve=>{start=resolve;}),hold=new Promise(resolve=>{release=resolve;});
 const controller=new AbortController();
 const f=fixture({local:()=>({reference:'100',unfinished:true}),status:()=>({...state,originalTransactionId:'100',
   sandboxAccessPending:true,sandboxAccessDiagnostic:'UM-AP-SESSION-DEVICE'}),
   restore:async()=>{start();await hold;return {purchases:[{reference:'999'}]};}});
 const attempt=f.out.readAppleStoreState({restaurantId:'one',accessToken:'session1',syncDevice:true,signal:controller.signal});
 await entered;
 const before=f.calls.length;
 controller.abort();
 release();
 await assert.rejects(attempt,{name:'AbortError'});
 assert.equal(f.calls.length,before);assert.ok(!f.calls.some(c=>c[0]==='finish'));
});
