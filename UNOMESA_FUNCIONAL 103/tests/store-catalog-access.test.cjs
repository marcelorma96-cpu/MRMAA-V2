const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const transpile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function local(file,overrides={},cache={}){
 file=path.resolve(file);if(cache[file])return cache[file];const out={};cache[file]=out;
 vm.runInNewContext(transpile(fs.readFileSync(file,'utf8')),{exports:out,process,URL,require:id=>id in overrides?overrides[id]:id.startsWith('.')?local(path.resolve(path.dirname(file),id+'.ts'),overrides,cache):require(id)});return out;
}
const plans=local('lib/plans.ts'),catalog=local('lib/store-catalog.ts');

function panel({device='apple',provider=null,account={},language='es',fail=false,empty=false,api,bridge,onlyCycle,canCheckout=true,changesAllowed}={}){
 const slots=[],effects=[],calls=[];let cursor=0,tree,sourceFail=fail,sourceEmpty=empty;
 const hooks={...React,
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useRef(initial){const i=cursor++;return slots[i]??=( {current:initial} );},
  useCallback(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((v,j)=>!Object.is(old.deps[j],v)))slots[i]={deps,fn};return slots[i].fn;},
  useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j]))){old?.cleanup?.();slots[i]={deps};effects.push(()=>{slots[i].cleanup=fn();});}},
 };
 const forbidden=()=>{throw new Error('Catalog browsing must not call a billing API or the database');};
 const modules={react:hooks,'react/jsx-runtime':require('react/jsx-runtime'),'@/lib/supabase':{supabase:{rpc:forbidden,auth:{getSession:api?async()=>({data:{session:{access_token:'fixture'}}}):forbidden}}},
  './app-preferences':{useAppPreferences:()=>({language})},'@/lib/plans':plans,'@/lib/store-catalog':catalog,
  '@/lib/store-billing-message':local('lib/store-billing-message.ts'),'@/lib/legal-routes':local('lib/legal-routes.ts'),
  '@/lib/billing-presentation':local('lib/billing-presentation.ts'),'@/lib/subscription-management':local('lib/subscription-management.ts'),
  '@/lib/store-native':{nativeStore:()=>device,nativeShell:()=>!!device,storeRequest:async(action,args)=>{calls.push({action,args});if(bridge&&action!=='catalog')return bridge(action,args);assert.equal(action,'catalog');if(sourceFail)throw new Error('Store temporarily unavailable');return {products:sourceEmpty?[]:args.products.filter(p=>!onlyCycle||p.cycle===onlyCycle).map(p=>({...p,price:'$25.00'}))};}},
  './store-billing.module.css':{default:new Proxy({},{get:(_,key)=>key})},
 };
 const win=new EventTarget(),doc=new EventTarget();
 win.__unomesaStoreChangesAllowed=changesAllowed;
 const out={};vm.runInNewContext(transpile(fs.readFileSync('components/store-billing-panel.tsx','utf8')+'\nexport {StoreBillingPanel};'),{exports:out,require:id=>{assert.ok(id in modules,id);return modules[id];},fetch:api,Event,window:win,document:doc});
 const reload=async()=>{};
 function render(){cursor=0;tree=out.StoreBillingPanel({restaurantId:'real-restaurant',provider,mode:'live',canCheckout,reload,account:{is_owner:true,trial_exempt:false,can_write:true,plan_code:'advanced',...account}});while(effects.length)effects.shift()();}
 async function settle(){render();await new Promise(setImmediate);render();return renderToStaticMarkup(tree);}
 function walk(node){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(walk);return [node,...walk(node.props?.children)];}
 return {calls,settle,returnFromStore:()=>win.dispatchEvent(new Event('unomesa:billing-return')),nodes:()=>walk(tree),get tree(){return tree;},setLanguage(value){language=value;},recover(){sourceFail=false;sourceEmpty=false;},cleanup(){slots.forEach(s=>s?.cleanup?.());}};
}

for(const device of ['apple','google_play'])for(const variant of [
 {name:'ordinary owner',account:{},buy:true},
 {name:'complimentary owner',account:{trial_exempt:true},buy:false},
 {name:'employee',account:{is_owner:false},buy:false},
 {name:'web subscriber',provider:'lemon_squeezy',account:{},buy:false},
 {name:'other store subscriber',provider:device==='apple'?'google_play':'apple',account:{},buy:false},
])test(`${device}: ${variant.name} sees store plans without billing writes`,async()=>{
 const f=panel({device,...variant});const html=await f.settle();assert.equal(f.calls.length,1);assert.equal(f.calls[0].args.products.length,6);
 assert.match(html,/Planes disponibles/);assert.match(html,/Basic/);assert.match(html,/Intermediate/);assert.match(html,/\$25.00/);
 assert.equal(html.includes('>Suscribirse</button>'),variant.buy);f.cleanup();
});
test('retry recovers failed or empty catalogs without reopening or restoring purchases',async()=>{
 for(const options of [{fail:true},{empty:true}]){
  const f=panel(options);assert.match(await f.settle(),/Volver a cargar planes/);f.recover();
  f.nodes().find(n=>n.type==='button'&&n.props.children==='Volver a cargar planes').props.onClick();
  const html=await f.settle();assert.equal(f.calls.length,2);assert.match(html,/\$25.00/);assert.doesNotMatch(html,/role="alert"/);f.cleanup();
 }
});
test('changing locations requests the exact platform IDs/base plans and annual switches do not purchase',async()=>{
 for(const device of ['apple','google_play']){
  const f=panel({device});await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Anual').props.onClick();
  assert.match(await f.settle(),/año/);assert.equal(f.calls.length,1);
  f.nodes().find(n=>n.type==='input'&&n.props.type==='number').props.onChange({target:{value:'4'}});
  const html=await f.settle(),last=f.calls.at(-1).args.products;assert.equal(last.length,1);assert.equal(last[0].branches,4);
  assert.equal(last[0].productId,device==='apple'?'com.unomesa.advanced.branches4.month':'multiple_locations');assert.equal(last[0].basePlan,'4-branches');
  assert.match(html,/4 sucursales/);assert.doesNotMatch(html,/>Anual</);f.cleanup();
 }
});
test('English catalog and non-native management remain available',async()=>{
 const en=panel({language:'en'});assert.match(await en.settle(),/Available plans/);en.cleanup();
 const web=panel({device:null,provider:'apple',canCheckout:false,account:{billing_current_period_end:'2099-01-01'}});const html=await web.settle();assert.equal(web.calls.length,0);assert.match(html,/Gestionar con Apple/);web.cleanup();
});

function server({mode='test',enabled=true,exempt=false,source=null,authorized=false,owner=true}={}){
 const writes=[],checks=[],calls=[];class BillingError extends Error{constructor(m,status=400,code='BILLING_ERROR'){super(m);this.status=status;this.code=code;}}
 const admin={from(table){calls.push(table);const q={select(){return q;},eq(){return q;},in(){return Promise.resolve({count:1,error:null});},maybeSingle:async()=>({data:source,error:null})};return q;},rpc:async(name,args)=>{writes.push({name,args});return {data:'test-token',error:null};}};
 const client={rpc:async()=>({data:exempt,error:null})};
 const modules={
  './apple-sandbox-deployment':local('lib/apple-sandbox-deployment.ts'),
  './branch-server':{assertBranchDowngrade:async()=>{}},'./branches':local('lib/branches.ts'),
  './billing-server':{BillingError,requestBody:async req=>req.body,billingContext:async()=>{if(!owner)throw new BillingError('owner',403);return {admin,client,user:{id:'owner'},restaurant:{id:'real-restaurant'}};},strictRateLimit:async()=>{},acquireBilling:async()=>({lease_token:'lease'}),releaseBilling:async()=>{}},
  './store-catalog':catalog,'./plans':plans,'./server-scale':{},
  './store-verification':{assertStoreCredentials(){checks.push('credentials');},storeMode(){checks.push('mode');if(!mode)throw new BillingError('not configured',503);return mode;},assertStoreEnabled(){checks.push('enabled');if(!enabled)throw new BillingError('disabled',503);},assertTestRestaurant(m){checks.push('sandbox');if(m==='test'&&!authorized)throw new BillingError('sandbox not allowed',403);}},
 };
 const out={};vm.runInNewContext(transpile(fs.readFileSync('lib/store-billing-server.ts','utf8')),{exports:out,require:id=>id in modules?modules[id]:require(id),Date,Buffer,process});
 return {writes,checks,calls,async run(action,extra={}){const r=await out.storeAction({url:'https://www.unomesa.com/api/billing/store',headers:new Headers(),body:{action,provider:'apple',plan:'basic',cycle:'month',branches:1,...extra}});return {status:r.status,body:await r.json()};}};
}
test('catalog endpoint works without billing configuration, sandbox UUID or payment eligibility and performs no writes',async()=>{
 for(const options of [{mode:null,enabled:false},{exempt:true},{source:{provider:'lemon_squeezy',mode:'live'}},{}]){
  const f=server(options),r=await f.run('catalog');assert.equal(r.status,200);assert.equal(r.body.products.length,6);assert.deepEqual(f.writes,[]);assert.deepEqual(f.checks,[]);assert.deepEqual(f.calls,[]);
 }
});
test('a real restaurant cannot prepare a sandbox purchase after browsing the catalog',async()=>{
 const f=server();assert.equal((await f.run('catalog')).status,200);assert.equal((await f.run('prepare')).status,403);assert.deepEqual(f.writes,[]);
});
test('live purchases work without a UUID list; explicit test restaurants can still test',async()=>{
 for(const options of [{mode:'live'},{mode:'test',authorized:true}]){
  const f=server(options),r=await f.run('prepare');assert.equal(r.status,200);assert.equal(r.body.accountToken,'test-token');assert.equal(f.writes.length,1);assert.equal(f.writes[0].name,'v2_store_prepare');
 }
});
test('catalog access never bypasses purchase ownership, exemptions, enablement or original provider',async()=>{
 for(const options of [{mode:'live',exempt:true},{mode:'live',enabled:false},{mode:'live',owner:false},{mode:'live',source:{provider:'lemon_squeezy',mode:'live'}},{mode:'live',source:{provider:'apple',mode:'test'}}]){
  const f=server(options),r=await f.run('prepare');assert.ok(r.status>=400);assert.deepEqual(f.writes,[]);
 }
});

test('the same reported review rejection is shown in the app language before opening checkout',async()=>{
 for(const language of ['en','es'])for(const device of ['apple','google_play']){
  const actions=[];
  const f=panel({language,device,api:async(url,init)=>{
   actions.push(JSON.parse(init.body).action);
   return {ok:false,status:403,json:async()=>({code:'STORE_TEST_RESTAURANT',error:'Las compras de prueba requieren un restaurante de pruebas autorizado.'})};
  }});
  await f.settle();
  f.nodes().find(n=>n.type==='button'&&['Subscribe','Suscribirse'].includes(n.props.children)).props.onClick();
  const html=await f.settle();assert.deepEqual(actions,['prepare']);
  assert.match(html,language==='en'?/Test purchases are unavailable for this restaurant/:/Este restaurante no está habilitado para compras de prueba/);
  assert.doesNotMatch(html,/Las compras de prueba requieren/);
  assert.deepEqual(f.calls.map(c=>c.action),['catalog']);
  f.setLanguage(language==='en'?'es':'en');
  assert.match(await f.settle(),language==='en'?/Este restaurante no está habilitado/:/Test purchases are unavailable/);
  f.cleanup();
 }
});

test('verified current package has no duplicate purchase action and partial catalogs only display available periods',async()=>{
 const f=panel({device:'apple',provider:'apple',canCheckout:false,onlyCycle:'year',
  account:{billing_current_period_end:'2099-01-01',billing_cycle:'year',plan_code:'basic'}});
 const html=await f.settle();assert.match(html,/Plan actual/);assert.doesNotMatch(html,/>Mensual</);
 assert(f.nodes().some(n=>n.type==='button'&&n.props.children==='Plan actual'&&n.props.disabled));assert.match(html,/Cambiar paquete/);f.cleanup();
});

test('restore skips a foreign purchase then verifies and finishes just the matching purchase',async()=>{
 const refs=[],finished=[];
 const f=panel({device:'apple',language:'en',bridge:async(action,args)=>{
  if(action==='restore')return {purchases:[{reference:'foreign'},{reference:'own'}]};
  assert.equal(action,'finish');finished.push(args.reference);return {};
 },api:async(url,init)=>{
  const b=JSON.parse(init.body);assert.equal(b.action,'verify');refs.push(b.reference);
  if(b.reference==='foreign')return {ok:false,status:409,json:async()=>({code:'STORE_ACCOUNT_MISMATCH'})};
  return {ok:true,json:async()=>({verified:true,status:'active'})};
 }});
 await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Restore purchases').props.onClick();
 assert.match(await f.settle(),/Purchase verified/);assert.deepEqual(refs,['foreign','own']);assert.deepEqual(finished,['own']);f.cleanup();
});

test('signed evidence of a scheduled plan change is distinguished from the current entitlement',async()=>{
 const actions=[];const product='com.unomesa.basic.month';
 const f=panel({language:'en',provider:'apple',canCheckout:false,account:{billing_current_period_end:'2099-01-01',billing_cycle:'month'},
  bridge:async action=>action==='purchase'?{purchases:[{reference:'fixture'}]}:{},
  api:async(url,init)=>{const b=JSON.parse(init.body);actions.push(b.action);return {ok:true,json:async()=>b.action==='prepare'?{productId:product}:{
    verified:true,status:'active',productId:'com.unomesa.advanced.month',scheduledProductId:product
  }};}});
 await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Change package').props.onClick();
 assert.match(await f.settle(),/scheduled for renewal/);assert.deepEqual(actions,['prepare','verify']);f.cleanup();
});

test('an unrecognized native or server message uses localized text and never exposes raw diagnostics',()=>{
 const {storeErrorMessage}=local('lib/store-billing-message.ts');
 assert.match(storeErrorMessage({message:'Las compras de prueba requieren un restaurante de pruebas autorizado.'},true),/^Test purchases/);
 assert.match(storeErrorMessage({message:'Unknown raw native text'},false),/^No se pudo/);
 assert.match(storeErrorMessage({code:'STORE_NOT_CONFIGURED',message:'not public: UM-S04'},true),/^Purchases are not available.+\(UM-S04\)$/);
});

test('a prepared first checkout can be cancelled or pending without becoming a paid subscription',async()=>{
 for(const device of ['apple','google_play'])for(const outcome of ['cancelled','pending']){
  const actions=[];
  const f=panel({device,provider:device,language:'en',account:{subscription_status:'trialing',trial_ends_at:'2099-01-01'},
   bridge:async action=>{assert.equal(action,'purchase');return {[outcome]:true};},
   api:async(url,init)=>{const {action}=JSON.parse(init.body);actions.push(action);assert.equal(action,'prepare');return {ok:true,json:async()=>({accountToken:'example',productId:'example'})};}
  });
  await f.settle();
  f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe').props.onClick();
  const html=await f.settle();
  assert.deepEqual(actions,['prepare']);
  assert.match(html,/Free trial/);assert.match(html,/>Subscribe</);assert.match(html,/Restore purchases/);
  assert.doesNotMatch(html,/Purchased through:|Manage subscription|Change package|Current plan|Refresh status/);
  assert.match(html,outcome==='cancelled'?/Purchase cancelled\./:/Awaiting approval or payment/);
  f.cleanup();
 }
});

test('turning off renewal keeps the verified plan until expiry; expiry or revocation does not promise access',async()=>{
 for(const device of ['apple','google_play']){
  const account={subscription_status:'active',billing_current_period_end:'2099-01-01',billing_cycle:'month',billing_cancel_at_period_end:true,plan_code:'basic'};
  const examples=[
   {account,canCheckout:false,current:true,ended:false},
   {account:{...account,billing_current_period_end:'2000-01-01',subscription_status:'cancelled'},canCheckout:true,current:false,ended:true},
   {account:{...account,subscription_status:'cancelled'},canCheckout:true,current:false,ended:false},
  ];
  for(const sample of examples){
   const f=panel({device,provider:device,language:'en',...sample});const html=await f.settle();
   assert.match(html,/Purchased through:/);assert.match(html,/Manage subscription/);
   if(sample.current){
    assert.match(html,/>Active</);assert.match(html,/Automatic renewal is off. Access continues/);assert.match(html,/>Current plan</);assert.match(html,/>Change package</);
   }else{
    assert.match(html,/>Inactive</);assert.doesNotMatch(html,/Access continues|Current plan|Change package/);assert.match(html,/>Subscribe</);
   }
   if(sample.ended)assert.match(html,/Period ended:/);
   f.cleanup();
  }
 }
});

test('refresh and return from the store surface a verified scheduled renewal; unsupported states do not',async()=>{
 for(const device of ['apple','google_play']){
  const calls=[];let scheduled='next',status='active';
  const f=panel({device,provider:device,language:'en',canCheckout:false,account:{billing_current_period_end:'2099-01-01'},
   bridge:async action=>{assert.equal(action,'manage');return {opened:true};},
   api:async(url,init)=>{
    calls.push(JSON.parse(init.body).action);
    assert.equal(url,'/api/billing/refresh');
    return {ok:true,json:async()=>({verified:true,status,productId:'current',scheduledProductId:scheduled})};
   }});
  await f.settle();
  function click(label){f.nodes().find(node=>node.props?.children===label&&node.type==='button').props.onClick();}
  click('Manage subscription');
  await f.settle();
  if(device==='google_play'){assert.deepEqual(calls,[]);f.returnFromStore();}
  assert.match(await f.settle(),/scheduled for renewal/);assert.deepEqual(calls,['refresh']);
  f.returnFromStore();await f.settle();assert.deepEqual(calls,['refresh']);
  click('Refresh status');assert.match(await f.settle(),/scheduled for renewal/);
  scheduled='current';click('Refresh status');assert.doesNotMatch(await f.settle(),/scheduled for renewal/);
  scheduled='next';status='cancelled';click('Refresh status');assert.doesNotMatch(await f.settle(),/scheduled for renewal/);
  f.cleanup();
 }
});

test('a payment cancelled while pending does not hide an owned subscription during restore',async()=>{
 const replies={expiredAttempt:'STORE_PURCHASE_CANCELLED',waiting:'STORE_PENDING',foreign:'STORE_ACCOUNT_MISMATCH'};
 for(const references of [['expiredAttempt'],['expiredAttempt','waiting'],['expiredAttempt','waiting','foreign','own']]){
  const finished=[],attempted=[];
  const f=panel({device:'google_play',language:'en',bridge:async(action,args)=>{
   if(action==='restore')return {purchases:references.map(reference=>({reference}))};
   assert.equal(action,'finish');finished.push(args.reference);return {};
  },api:async(url,init)=>{
   const b=JSON.parse(init.body);attempted.push(b.reference);assert.equal(b.action,'verify');
   if(replies[b.reference])return {ok:false,status:409,json:async()=>({code:replies[b.reference]})};
   return {ok:true,json:async()=>({verified:true,status:'active'})};
  }});
  await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Restore purchases').props.onClick();
  const html=await f.settle();assert.deepEqual(attempted,references);
  assert.match(html,references.includes('own')?/Purchase verified/:references.includes('waiting')?/Awaiting approval or payment/:/Purchase cancelled/);
  assert.deepEqual(finished,references.filter(ref=>ref==='own'));f.cleanup();
 }
});


test('a manually opened alternate iOS environment displays plans without initiating native purchases or restoration',async()=>{
 for(const language of ['en','es']){
  const f=panel({device:'apple',language,changesAllowed:false});
  const html=await f.settle();
  assert.match(html,language==='en'?/Purchases are unavailable in this environment/:/Las compras no están disponibles en este entorno/);
  assert.match(html,/\$25.00/);
  assert.doesNotMatch(html,/>Subscribe<|>Suscribirse<|>Restore purchases<|>Restaurar compras</);
  assert.deepEqual(f.calls.map(call=>call.action),['catalog']);
  f.cleanup();
 }
 const normal=panel({device:'apple',language:'en',changesAllowed:true});
 assert.match(await normal.settle(),/>Subscribe</);
 normal.cleanup();
});
