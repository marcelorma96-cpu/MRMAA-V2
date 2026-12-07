const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync('lib/initial-read.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(extra={}){const context={exports:{},AbortController,DOMException,setTimeout,clearTimeout,...extra};vm.runInNewContext(code,context);return context.exports;}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('temporary startup failures retry sequentially and settle only with complete data',async()=>{
 const {initialRead}=load();let attempts=0,active=0,maxActive=0;
 const value=await initialRead(async()=>{maxActive=Math.max(maxActive,++active);await delay(6);active--;if(++attempts<3)throw {status:503};return {rows:['verified']};},new AbortController().signal,{delayMs:1,timeoutMs:40});
 assert.deepEqual(value,{rows:['verified']});assert.equal(attempts,3);assert.equal(maxActive,1);
});
test('a stalled attempt is cancelled and a late completion cannot win over its retry',async()=>{
 const {initialRead}=load();let attempts=0,firstSignal,late;
 const value=await initialRead(signal=>{if(++attempts===1){firstSignal=signal;return new Promise(resolve=>late=resolve);}return Promise.resolve('current');},new AbortController().signal,{delayMs:1,timeoutMs:5});
 assert.equal(value,'current');assert.equal(firstSignal.aborted,true);late('stale');assert.equal(attempts,2);
});
test('permission, expired-session and missing-function errors stay actionable',async()=>{
 const {initialRead}=load();
 for(const failure of [{code:'42501'},{kind:'revoked'},{kind:'invalid_session'},{code:'PGRST202'},{status:401}]){
  let attempts=0;await assert.rejects(initialRead(async()=>{attempts++;throw failure},new AbortController().signal,{delayMs:1}),error=>error===failure);assert.equal(attempts,1);
 }
});
test('unmount cancels a pending attempt and its scheduled retries',async()=>{
 const {initialRead}=load(),controller=new AbortController();let attempts=0,activeSignal;
 const pending=initialRead(signal=>{attempts++;activeSignal=signal;return new Promise(()=>{})},controller.signal,{delayMs:1,timeoutMs:100});
 await delay(1);controller.abort();await assert.rejects(pending);await delay(8);assert.equal(attempts,1);assert.equal(activeSignal.aborted,true);
 const next=new AbortController();let retries=0;const waiting=initialRead(async()=>{retries++;throw {status:503}},next.signal,{delayMs:20});await delay(2);next.abort();await assert.rejects(waiting);await delay(25);assert.equal(retries,1);
});
test('startup reads wait while hidden or offline and resume without losing the pending read',async()=>{
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='hidden';win.navigator={onLine:true};
 const {initialRead}=load({document:doc,window:win});let attempts=0;
 const pending=initialRead(async()=>{attempts++;return 'ready'},new AbortController().signal,{delayMs:1});
 await delay(3);assert.equal(attempts,0);win.navigator.onLine=false;doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));await delay(3);assert.equal(attempts,0);win.navigator.onLine=true;win.dispatchEvent(new Event('online'));assert.equal(await pending,'ready');assert.equal(attempts,1);
});

test('the first verified list result reveals while newer queued refreshes are still running',async()=>{
 const effects=[],pending=[],results=[],reads=[];let refresh;
 const module={exports:{}};
 const source=ts.transpileModule(fs.readFileSync('lib/list-query.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{module,exports:module.exports,AbortController,require:id=>{
  if(id==='react')return {useEffect:fn=>effects.push(fn),useRef:value=>({current:value}),useState:value=>[value,next=>pending.push(next)]};
  if(id==='./initial-read')return load();
  if(id==='@/components/pull-refresh')return {useRefreshTask:fn=>{refresh=fn}};
  if(id==='@/components/presentation-loading')return {useModulePending:()=>{}};
  throw Error(id);
 }});
 module.exports.useListQuery({queryKey:'restaurant:today',version:'1',read:()=>new Promise(resolve=>reads.push(resolve)),onData:value=>results.push(value),onError:error=>{throw error},onLoading:()=>{}});
 const cleanups=effects.map(fn=>fn());await delay(1);assert.equal(reads.length,1);
 const refreshing=refresh();reads.shift()(['first verified page']);await delay(1);
 assert.deepEqual(results,[['first verified page']]);assert.equal(reads.length,1,'queued refresh is still pending');assert.equal(pending.at(-1),false,'first page must release startup without waiting for an empty refresh queue');
 const again=refresh();reads.shift()(['updated page']);await delay(1);assert.equal(reads.length,1);assert.equal(pending.at(-1),false);
 for(const cleanup of cleanups)cleanup?.();await Promise.all([refreshing,again]);
});

test('floor refresh invalidations coalesce without aborting a slow first snapshot; scope cleanup cancels it',async()=>{
 const module={exports:{}},source=ts.transpileModule(fs.readFileSync('lib/list-query.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{module,exports:module.exports,AbortController,require:()=>({})});
 const waiting=[],snapshots=[],signals=[];
 const queue=module.exports.createReadQueue({read:signal=>{signals.push(signal);return new Promise(resolve=>waiting.push(resolve))},onData:value=>snapshots.push(value),onError:error=>{throw error},onLoading:()=>{}});
 queue.refresh();for(let i=0;i<20;i++)queue.refresh();assert.equal(waiting.length,1);assert.equal(signals[0].aborted,false);
 waiting.shift()('first snapshot');await delay(1);assert.deepEqual(snapshots,['first snapshot']);assert.equal(waiting.length,1);assert.equal(signals[0].aborted,false);
 queue.stop();assert.equal(signals[1].aborted,true);waiting.shift()('old date late response');await delay(1);assert.deepEqual(snapshots,['first snapshot']);
});

function offlineQueryHarness(){
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='visible';win.navigator={onLine:true};
 const effects=[],pending=[],reads=[],results=[],errors=[],loading=[];let refresh;
 const module={exports:{}},source=ts.transpileModule(fs.readFileSync('lib/list-query.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{module,exports:module.exports,AbortController,document:doc,window:win,require:id=>{
  if(id==='react')return {useEffect:fn=>effects.push(fn),useRef:value=>({current:value}),useState:value=>[value,next=>pending.push(next)]};
  if(id==='./initial-read')return load({document:doc,window:win});
  if(id==='@/components/pull-refresh')return {useRefreshTask:fn=>{refresh=fn}};
  if(id==='@/components/presentation-loading')return {useModulePending:()=>{}};
  throw Error(id);
 }});
 const mount=key=>{
  effects.length=0;
  module.exports.useListQuery({queryKey:key,version:'1',read:signal=>new Promise((resolve,reject)=>reads.push({signal,resolve,reject})),onData:value=>results.push(value),onError:error=>errors.push(error),onLoading:value=>loading.push(value)});
  const cleanup=effects.map(fn=>fn());return()=>cleanup.forEach(fn=>fn?.());
 };
 return {doc,win,reads,results,errors,pending,loading,mount,refresh:()=>refresh(),queue:module.exports.createReadQueue};
}

test('offline refreshes retain the last list result and resume a queued read only after reconnection',async()=>{
 const h=offlineQueryHarness(),cleanup=h.mount('restaurant-a:today');
 await delay(1);h.reads.shift().resolve({rows:['saved'],count:7});await delay(1);
 h.win.navigator.onLine=false;const waiting=h.refresh();await delay(2);
 assert.equal(h.reads.length,0,'known offline refresh must not reach the network');
 assert.deepEqual(h.results,[{rows:['saved'],count:7}]);assert.deepEqual(h.errors,[]);
 h.win.navigator.onLine=true;h.win.dispatchEvent(new Event('online'));await delay(1);
 assert.equal(h.reads.length,1);h.reads.shift().resolve({rows:['updated'],count:8});await delay(1);
 // An online event and an already queued invalidation can coalesce one follow-up.
 if(h.reads.length){h.reads.shift().resolve({rows:['updated'],count:8});await delay(1);}
 await waiting;assert.deepEqual(h.results.at(-1),{rows:['updated'],count:8});cleanup();
});

test('an in-flight offline failure keeps its own cached result but never suppresses permission errors or a new query failure',async()=>{
 const h=offlineQueryHarness();let cleanup=h.mount('restaurant-a:today');
 await delay(1);h.reads.shift().resolve({rows:['verified']});await delay(1);
 const refreshing=h.refresh();await delay(1);h.win.navigator.onLine=false;h.reads.shift().reject({status:0,message:'Failed to fetch'});await refreshing;
 assert.deepEqual(h.results,[{rows:['verified']}]);assert.deepEqual(h.errors,[]);
 h.win.navigator.onLine=true;const denied=h.refresh();await delay(1);h.win.navigator.onLine=false;h.reads.shift().reject({status:403,code:'42501'});await denied;
 assert.equal(h.errors.at(-1).code,'42501');cleanup();
 h.win.navigator.onLine=true;cleanup=h.mount('restaurant-b:tomorrow');await delay(1);
 h.win.navigator.onLine=false;h.reads.shift().reject({status:403,code:'42501'});await delay(1);
 assert.equal(h.errors.length,2,'a new query has no prior authorized data to retain');cleanup();
});

test('switching scope or unmounting while offline cancels paused reads and does not publish an old snapshot',async()=>{
 const h=offlineQueryHarness();let cleanup=h.mount('restaurant-a:today');
 await delay(1);h.reads.shift().resolve('restaurant-a snapshot');await delay(1);
 h.win.navigator.onLine=false;const waiting=h.refresh();await delay(1);assert.equal(h.reads.length,0);
 cleanup();await waiting;
 cleanup=h.mount('restaurant-b:tomorrow');await delay(1);assert.equal(h.reads.length,0);
 h.win.navigator.onLine=true;h.win.dispatchEvent(new Event('online'));await delay(1);
 assert.equal(h.reads.length,1);h.reads.shift().resolve('restaurant-b snapshot');await delay(1);
 if(h.reads.length){h.reads.shift().resolve('restaurant-b snapshot');await delay(1);}
 assert.deepEqual(h.results.filter(value=>value==='restaurant-a snapshot'),['restaurant-a snapshot']);
 assert.equal(h.results.at(-1),'restaurant-b snapshot');cleanup();
});
