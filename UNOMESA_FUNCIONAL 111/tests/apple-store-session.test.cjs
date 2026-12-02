const {test}=require('node:test');
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync('lib/apple-store-session.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const state={verified:true,provider:'apple',mode:'test',plan:'basic',cycle:'month',status:'active',branches:1,ends_at:'2099-01-01',cancel_at_period_end:false,can_checkout:false,productId:'com.unomesa.basic.month'};
function fixture({device='apple',version=2,identity,local,status,deviceProof}={}){
 const calls=[],out={},win=new EventTarget();win.__unomesaNativeBilling=1;if(version>=2)win.__unomesaAppleCurrentPurchase=1;
 const fetch=async(url,options)=>{
  const {action,reference,restaurant_id,provider,deviceProof:sentProof}=JSON.parse(options.body);
  assert.equal(sentProof,action==='status'?deviceProof:undefined);
  const token=options.headers.Authorization; calls.push([action,restaurant_id,token,reference]);
  assert.equal(provider,'apple');assert.equal(url,'/api/billing/store');
  let payload=action==='identity'?{accountToken:identity?await identity(restaurant_id):'owner-bind'}:await(status||(()=>state))(reference,restaurant_id);
  return {ok:true,json:async()=>payload};
 };
 const native=async(action,args)=>{
  calls.push([action,args]);if(action==='finish')return {};
  assert.equal(action,'current');return await(local||(()=>({reference:'100'})))(args.accountToken);
 };
 const imports={'./store-native':{nativeStore:()=>device,storeRequest:native,deviceSandboxEvidence:async()=>deviceProof?{deviceProof}:{}},'./store-billing-message':{StoreBillingError:Error}};
 vm.runInNewContext(code,{exports:out,require:k=>imports[k],window:win,Event,fetch,AbortSignal,Date,setTimeout});
 return {out,win,calls,read:(restaurantId='one',accessToken='session1')=>out.readAppleStoreState({restaurantId,accessToken})};
}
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
