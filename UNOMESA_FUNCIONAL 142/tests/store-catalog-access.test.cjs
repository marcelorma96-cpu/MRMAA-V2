const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const transpile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function local(file,overrides={},cache={}){
 file=path.resolve(file);if(cache[file])return cache[file];const out={};cache[file]=out;
 vm.runInNewContext(transpile(fs.readFileSync(file,'utf8')),{exports:out,process,require:id=>id in overrides?overrides[id]:id.startsWith('.')?local(path.resolve(path.dirname(file),id+'.ts'),overrides,cache):require(id)});return out;
}
const plans=local('lib/plans.ts'),catalog=local('lib/store-catalog.ts');
const billingMessages=local('lib/store-billing-message.ts');
const appleSession=local('lib/apple-store-session.ts',{'./store-native':{nativeStore:()=>null}});


function panel({appleEntry,device='apple',provider=null,account={},appleState=null,checkingApple=false,language='es',fail=false,empty=false,appleCurrent=false,api,bridge,onlyCycle,canCheckout=true,billingSource,appleReadError,reload=async()=>{}}={}){
 const slots=[],effects=[],calls=[];let cursor=0,tree,sourceFail=fail,sourceEmpty=empty;
 const hooks={...React,
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useRef(initial){const i=cursor++;return slots[i]??=( {current:initial} );},
  useCallback(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((v,j)=>!Object.is(old.deps[j],v)))slots[i]={deps,fn};return slots[i].fn;},
  useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j]))){old?.cleanup?.();slots[i]={deps};effects.push(()=>{slots[i].cleanup=fn();});}},
 };
 const forbidden=()=>{throw new Error('Catalog browsing must not call a billing API or the database');};
 const modules={react:hooks,'react/jsx-runtime':require('react/jsx-runtime'),'@/lib/session-verification':local('lib/session-verification.ts'),'@/lib/initial-read':local('lib/initial-read.ts'),'@/lib/supabase':{supabase:{rpc:forbidden,auth:{getSession:api?async()=>({data:{session:{access_token:'fixture',user:{id:'owner'}}}}):forbidden}}},
  './app-preferences':{useAppPreferences:()=>({language})},'@/lib/plans':plans,'@/lib/store-catalog':catalog,
  './use-trial-days':{useTrialDays:local('lib/billing-presentation.ts').trialDaysRemaining},
  '@/lib/store-billing-message':billingMessages,'@/lib/legal-routes':local('lib/legal-routes.ts'),
  '@/lib/apple-store-session':appleCurrent?{...appleSession,supportsAppleStoreState:()=>true}:appleSession,'@/lib/billing-presentation':local('lib/billing-presentation.ts'),'@/lib/subscription-management':local('lib/subscription-management.ts'),
  '@/lib/store-native':{nativeStore:()=>device,nativeShell:()=>!!device,deviceSandboxEvidence:async()=>({}),supportsAppleDeviceProof:()=>false,storeRequest:async(action,args)=>{calls.push({action,args});if(bridge&&action!=='catalog')return bridge(action,args);assert.equal(action,'catalog');if(sourceFail)throw new Error('Store temporarily unavailable');return {products:sourceEmpty?[]:args.products.filter(p=>!onlyCycle||p.cycle===onlyCycle).map(p=>({...p,price:'$25.00'}))};}},
  './store-billing.module.css':{default:new Proxy({},{get:(_,key)=>key})},
 };
 const win=new EventTarget(),doc=new EventTarget();
 const out={};vm.runInNewContext(transpile(fs.readFileSync('components/store-billing-panel.tsx','utf8')+'\nexport {StoreBillingPanel};'),{exports:out,require:id=>{assert.ok(id in modules,id);return modules[id];},fetch:api,Event,AbortController,requestAnimationFrame:callback=>setTimeout(callback,0),window:win,document:doc,setTimeout,clearTimeout});
 function render(){cursor=0;tree=out.StoreBillingPanel({appleEntry,restaurantId:'real-restaurant',provider,mode:'live',canCheckout,billingSource,reload,beginAction:()=>()=>{},appleState,checkingApple,appleReadError,account:{is_owner:true,trial_exempt:false,can_write:true,plan_code:'advanced',...account}});while(effects.length)effects.shift()();}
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
])test(`${device}: ${variant.name} sees only the relevant billing controls without writes`,async()=>{
 const f=panel({device,...variant});const html=await f.settle();if (variant.provider) {
  assert.equal(f.calls.length,0);assert.doesNotMatch(html,/Planes disponibles|Restaurar compras|>Suscribirse</);f.cleanup();return;
 }
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].args.products.length,6);
 assert.match(html,/Planes disponibles/);assert.match(html,/Basic/);assert.match(html,/Intermediate/);assert.match(html,/\$25.00/);
 assert.equal(html.includes('>Suscribirse</button>'),variant.buy);f.cleanup();
});
test('a passive Apple lookup during a trial offers a status retry and keeps the catalog and the actual purchase guidance distinct',async()=>{
 for(const language of ['es','en']){
  const en=language==='en',cause=new billingMessages.StoreBillingError('STORE_APPLE_LOOKUP','private-detail UM-AP-LOOKUP',503);
  const account={subscription_status:'trialing',trial_ends_at:new Date(Date.now()+5*86400000).toISOString()};
  let reads=0;
  const f=panel({language,account,appleReadError:{cause},reload:async()=>{reads++;}});
  const html=await f.settle();
  assert.match(html,/UM-AP-LOOKUP/);assert.match(html,en?/subscription status with Apple/:/estado de tu suscripción con Apple/);
  assert.match(html,en?/Free trial/:/Prueba gratis|Prueba gratuita/);assert.match(html,en?/Available plans/:/Planes disponibles/);
  assert.doesNotMatch(html,/Check purchase|Verificar compra|private-detail/);
  const button=f.nodes().find(n=>n.type==='button'&&n.props.children===(en?'Retry':'Reintentar'));
  assert.equal(button.props.disabled,false);button.props.onClick();assert.equal(reads,1);
  assert.deepEqual(f.calls.map(c=>c.action),['catalog']);
  assert.match(billingMessages.storeErrorMessage(cause,en),en?/Check purchase/:/Verificar compra/);
  f.cleanup();
  const busy=panel({language,account,appleReadError:{cause},checkingApple:true});
  await busy.settle();
  assert.equal(busy.nodes().find(n=>n.type==='button'&&n.props.children===(en?'Checking…':'Consultando…')).props.disabled,true);
  busy.cleanup();
 }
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
  if(device==='apple'){
   const options=f.nodes().filter(n=>n.type==='button'&&/sucursal/.test(n.props['aria-label']||''));
   assert.deepEqual(options.map(n=>n.props['aria-label']),['1 sucursal','2 sucursales','3 sucursales','4 sucursales']);
   for (const count of [2,3,4]){
    f.nodes().find(n=>n.type==='button'&&n.props['aria-label']===count+' sucursales').props.onClick();
    await f.settle();
    assert.deepEqual(Array.from(f.calls.at(-1).args.products,p=>p.productId),['com.unomesa.advanced.branches'+count+'.month']);
   }
   assert.ok(f.calls.every(c=>c.action==='catalog'));
  } else {
   f.nodes().find(n=>n.type==='input'&&n.props.type==='number').props.onChange({target:{value:'4'}});
  }
  const html=await f.settle(),last=f.calls.at(-1).args.products;assert.equal(last.length,1);assert.equal(last[0].branches,4);
  assert.equal(last[0].productId,device==='apple'?'com.unomesa.advanced.branches4.month':'multiple_locations');assert.equal(last[0].basePlan,'4-branches');
  assert.match(html,/4 sucursales/);assert.doesNotMatch(html,/>Anual</);f.cleanup();
 }
});
test('English catalog and non-native management remain available',async()=>{
 const en=panel({language:'en'});assert.match(await en.settle(),/Available plans/);en.cleanup();
 const web=panel({device:null,provider:'apple',canCheckout:false,account:{billing_current_period_end:'2099-01-01'}});const html=await web.settle();assert.equal(web.calls.length,0);assert.match(html,/Gestionar con Apple/);web.cleanup();
});

function server({mode='live',enabled=true,exempt=false,source=null,authorized=false,owner=true}={}){
 const writes=[],checks=[],calls=[],limits=[];class BillingError extends Error{constructor(m,status=400,code='BILLING_ERROR'){super(m);this.status=status;this.code=code;}}
 const admin={from(table){calls.push(table);const q={select(){return q;},eq(){return q;},in(){return Promise.resolve({count:1,error:null});},maybeSingle:async()=>({data:source,error:null})};return q;},rpc:async(name,args)=>{writes.push({name,args});return {data:name==='v2_billing_first_google_attempt'?{accountToken:'test-token',switchStartedAt:'2026-12-01T16:00:00Z'}:'test-token',error:null};}};
 const client={rpc:async()=>({data:exempt,error:null})};
 const modules={
  './branch-server':{assertBranchDowngrade:async()=>{}},'./branches':local('lib/branches.ts'),
  './session-verification':local('lib/session-verification.ts'),
  './billing-server':{BillingError,requestBody:async req=>req.body,billingContext:async()=>{if(!owner)throw new BillingError('owner',403);return {admin,client,user:{id:'owner'},restaurant:{id:'real-restaurant'}};},strictRateLimit:async(req,bucket,limit,ownerId)=>{limits.push({bucket,limit,ownerId});},acquireBilling:async()=>({lease_token:'lease'}),releaseBilling:async()=>{}},
  './store-catalog':catalog,'./plans':plans,'./server-scale':{},
  './store-verification':{assertStoreCredentials(){checks.push('credentials');},storeMode(){checks.push('mode');if(mode!=='live')throw new BillingError('not configured',503);return mode;},assertStoreEnabled(){checks.push('enabled');if(!enabled)throw new BillingError('disabled',503);},assertTestRestaurant(m){checks.push('sandbox');if(m==='test'&&!authorized)throw new BillingError('sandbox not allowed',403);}},
 };
 const out={};vm.runInNewContext(transpile(fs.readFileSync('lib/store-billing-server.ts','utf8')),{exports:out,require:id=>id in modules?modules[id]:require(id),Date,Buffer,process});
 return {writes,checks,calls,limits,async run(action,extra={}){const r=await out.storeAction({body:{action,provider:'apple',plan:'basic',cycle:'month',branches:1,...extra}});return {status:r.status,body:await r.json()};}};
}
test('automatic store reads do not use the authenticated owner’s checkout quota',async()=>{
 const f=server();
 for(const action of ['catalog','identity','status','prepare','verify','release_intent'])await f.run(action);
 assert.deepEqual(f.limits.map(call=>call.bucket),[
  'billing:store-read','billing:store-read','billing:store-read','billing:store-write','billing:store-write','billing:store-write']);
 assert.ok(f.limits.every(call=>call.ownerId==='owner'&&call.limit===30));
 const nonOwner=server({owner:false});await nonOwner.run('prepare');assert.deepEqual(nonOwner.limits,[]);
});
test('catalog endpoint works without billing configuration, sandbox UUID or payment eligibility and performs no writes',async()=>{
 for(const options of [{mode:null,enabled:false},{exempt:true},{source:{provider:'lemon_squeezy',mode:'live'}},{}]){
  const f=server(options),r=await f.run('catalog');assert.equal(r.status,200);assert.equal(r.body.products.length,6);assert.deepEqual(f.writes,[]);assert.deepEqual(f.checks,[]);assert.deepEqual(f.calls,[]);
 }
});
test('browsing and cancelling cannot bind an account to a payment environment',async()=>{
 const f=server();assert.equal((await f.run('catalog')).status,200);
 const result=await f.run('prepare');assert.equal(result.status,200);assert.equal(result.body.accountToken,'test-token');
 assert.equal(f.writes.length,1);assert.equal(f.writes[0].name,'v2_apple_open_intent');
 assert.equal(Object.hasOwn(f.writes[0].args,'p_mode'),false);
});
test('only an unbound, compatible live Play client opens a tracked first attempt',async()=>{
 for(const [options,capability,tracked] of [[{},true,true],[{},undefined,false],[{source:{provider:'google_play',mode:'live'}},true,false]]){
  const f=server(options),result=await f.run('prepare',{provider:'google_play',firstPlayAttempt:capability});
  assert.equal(result.status,200);assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].name,tracked?'v2_billing_first_google_attempt':'v2_store_prepare');
  assert.equal(result.body.accountToken,'test-token');
  if(tracked){assert.equal(result.body.attempt,f.writes[0].args.p_attempt);assert.ok(result.body.switchStartedAt);}
  else{assert.equal(result.body.switchStartedAt,undefined);}
 }
});
test('an Apple owner can start checkout without a UUID list including a legacy sandbox binding',async()=>{
 for(const options of [{},{source:{provider:'apple',mode:'test'}}]){
  const f=server(options),r=await f.run('prepare');assert.equal(r.status,200);
  assert.equal(f.writes.length,1);assert.equal(f.writes[0].name,'v2_apple_open_intent');
 }
});
test('catalog access never bypasses purchase ownership, exemptions, enablement or original provider',async()=>{
 for(const options of [{mode:'live',exempt:true},{mode:'live',enabled:false},{mode:'live',owner:false},{mode:'live',source:{provider:'lemon_squeezy',mode:'live'}},{mode:'test'}]){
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
 assert.match(html,/solo devolvió algunos planes/);
 f.nodes().find(n=>n.type==='button'&&n.props.children==='Volver a cargar planes').props.onClick();
 await f.settle();assert.deepEqual(f.calls.map(call=>call.action),['catalog','catalog']);
 assert(f.nodes().some(n=>n.type==='button'&&n.props.children==='Plan actual'&&n.props.disabled));assert.match(html,/Cambiar en App Store/);f.cleanup();
});

test('restore skips a foreign purchase then verifies and finishes just the matching purchase',async()=>{
 const refs=[],finished=[];
 const f=panel({device:'apple',language:'en',bridge:async(action,args)=>{
  if(action==='restore')return {purchases:[{reference:'7011'},{reference:'7012'}]};
  assert.equal(action,'finish');finished.push(args.reference);return {};
 },api:async(url,init)=>{
  const b=JSON.parse(init.body);assert.equal(b.action,'verify');refs.push(b.reference);
  if(b.reference==='7011')return {ok:false,status:409,json:async()=>({code:'STORE_ACCOUNT_MISMATCH'})};
  return {ok:true,json:async()=>({...testStoreState})};
 }});
 await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Restore purchases').props.onClick();
 assert.match(await f.settle(),/Purchase verified/);assert.deepEqual(refs,['7011','7012']);assert.deepEqual(finished,['7012']);f.cleanup();
});

test('signed evidence of a scheduled plan change is distinguished from the current entitlement',async()=>{
 const actions=[];const product='com.unomesa.basic.month';
 const f=panel({language:'en',provider:'apple',canCheckout:false,account:{billing_current_period_end:'2099-01-01',billing_cycle:'month'},
  bridge:async action=>{assert.equal(action,'manage');return {};},
  api:async(url,init)=>{const b=JSON.parse(init.body);actions.push(b.action);assert.equal(url,'/api/billing/refresh');return {ok:true,json:async()=>({
    ...testStoreState,plan:'advanced',productId:'com.unomesa.advanced.month',scheduledProductId:product
  })};}});
 await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Change in App Store').props.onClick();
 assert.match(await f.settle(),/scheduled for renewal/);assert.deepEqual(actions,['refresh']);f.cleanup();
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
   assert.match(html,/Purchased through:/);assert.match(html,/Manage subscription|Cancel subscription/);
   if(sample.current){
    assert.match(html,/>Active</);assert.match(html,/Automatic renewal is off. Access continues/);assert.match(html,/>Current plan</);assert.match(html,device==='apple'?/>Change in App Store</:/>Change package</);
   }else{
    assert.match(html,sample.ended?/>Period ended</:/>Inactive</);assert.doesNotMatch(html,/Access continues|Current plan|Change package/);assert.match(html,/>Subscribe</);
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
  click('Cancel subscription');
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

const testStoreState={verified:true,provider:'apple',mode:'test',reference:'7001',productId:'com.unomesa.basic.month',plan:'basic',cycle:'month',branches:1,status:'active',ends_at:'2099-01-01',cancel_at_period_end:false,can_checkout:false};
test('TestFlight shows the local time of the verified period in both languages',async()=>{
 const endsAt='2099-01-01T22:38:00.000Z';
 for(const [language,locale] of [['en','en-US'],['es','es-GT']]){
  const f=panel({appleState:{...testStoreState,ends_at:endsAt},language});
  const html=await f.settle();
  const expected=new Date(endsAt).toLocaleString(locale,{dateStyle:'medium',timeStyle:'short'});
  assert.ok(html.includes(`<time dateTime="${endsAt}">${expected}</time>`));
  f.cleanup();
 }
});
test('the current sandbox plan, Apple change and cancellation all follow the same verified StoreKit reference',async()=>{
 const requests=[];
 const f=panel({appleState:testStoreState,language:'en',bridge:async action=>{assert.equal(action,'manage');return {};},api:async(url,init)=>{
  const body=JSON.parse(init.body);requests.push(body);
  assert.equal(url,'/api/billing/store');
  assert.equal(body.reference,'7001');
  return {ok:true,json:async()=>body.action==='prepare'?{accountToken:'owner'}:{...testStoreState,cancel_at_period_end:true}};
 }});
 const html=await f.settle();
 assert.match(html,/Sandbox purchase/);assert.match(html,/Current plan/);assert.match(html,/Cancel subscription/);
 f.nodes().find(n=>n.type==='button'&&n.props.children==='Change in App Store').props.onClick();
 assert.match(await f.settle(),/Automatic renewal is off/);
 f.nodes().find(n=>n.type==='button'&&n.props.children==='Manage subscription').props.onClick();
 assert.match(await f.settle(),/Automatic renewal is off/);assert.deepEqual(requests.map(r=>r.action),['status','status']);
 f.cleanup();
});
test('verified sandbox state never labels a web, Android, non-owner, complimentary or real paid account as testing',async()=>{
 for(const variant of [{device:null},{device:'google_play'},{account:{is_owner:false}},{account:{trial_exempt:true}},{provider:'apple',account:{billing_current_period_end:'2099-01-01',subscription_status:'active'}},{provider:'apple',billingSource:{has_subscription:true},account:{subscription_status:'past_due'}}]){
  const f=panel({...variant,appleState:testStoreState,language:'en'});
  assert.doesNotMatch(await f.settle(),/Sandbox purchase/);f.cleanup();
 }
});
test('a public installation with no signed current test purchase offers a new, chargeable subscription',async()=>{
 const f=panel({language:'en',appleState:null});
 const html=await f.settle();assert.match(html,/Free trial/);assert.match(html,/>Subscribe</);assert.doesNotMatch(html,/Sandbox purchase/);f.cleanup();
});

test('Apple releases only the exact checkout attempt after explicit sheet cancellation and keeps it when pending',async()=>{
 for(const outcome of ['cancelled','pending','success']){
  const actions=[];const attempt='ce12e60d-8149-4e7a-a5f8-ff9fce20b3a2';
  const f=panel({language:'en',bridge:async action=>action==='purchase'?(outcome==='success'?{purchases:[{reference:'123'}]}:{[outcome]:true}):{},api:async(url,init)=>{
   const body=JSON.parse(init.body);actions.push(body);
   return {ok:true,json:async()=>body.action==='prepare'?{attempt}:body.action==='verify'?{...testStoreState}:{}};
  }});
  await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe').props.onClick();await f.settle();
  assert.deepEqual(actions.map(b=>b.action),outcome==='pending'?['prepare']:['prepare',outcome==='success'?'verify':'release_intent']);
  if(actions.length>1)assert.equal(actions[1].attempt,attempt);f.cleanup();
 }
});

const ended={subscription_status:'cancelled',billing_current_period_end:'2000-01-01',can_write:false};
test('verified expiry retains the original payment provider on every other store',async()=>{
 for(const device of ['apple','google_play'])for(const provider of ['apple','google_play','lemon_squeezy']){
  if(device===provider)continue;
  for(const source of [{management_provider:provider,source_ended:true,can_switch_provider:false},{can_switch_provider:true}]){
   const f=panel({device,provider,language:'en',account:ended,billingSource:{has_subscription:true,...source}});
   const html=await f.settle();assert.match(html,/Subscription ended/);
   assert.match(html,/Plan changes, renewal, and cancellation stay with the original provider/);
   assert.match(html,provider==='apple'?/Apple App Store/:provider==='google_play'?/Google Play/:/UnoMesa website/);
   assert.doesNotMatch(html,/Renew this restaurant’s subscription with/);
   if(device==='apple')assert.doesNotMatch(html,/play.google.com|billing=manage|Open unomesa.com/);
   assert.doesNotMatch(html,/Available plans|>Subscribe<|Restore purchases/);
   assert.deepEqual(f.calls,[]);f.cleanup();
  }
 }
});
test('first Play sheet tracks native cancellation, pending and lost replies individually',async()=>{
 for(const outcome of ['cancelled','pending','interrupted','staleCancellation']){
  const actions=[];
  const f=panel({device:'google_play',language:'en',account:{subscription_status:'trialing'},
   api:async(_,init)=>{
    const body=JSON.parse(init.body);actions.push(body);
    const result=body.action==='prepare'?{switchStartedAt:'epoch',attempt:'sheet',productId:'basic',accountToken:'tenant'}
     :body.action==='arm_handoff'?{armed:true}:body.action==='pending_handoff'?{pending:true}:{released:outcome!=='staleCancellation'};
    return {ok:true,json:async()=>result};
   },
   bridge:async()=>{if(outcome==='interrupted')throw new Error('lost connection');return outcome==='pending'?{pending:true,pendingReference:'pending-play-token'}:{cancelled:true};}});
  await f.settle();
  await f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe').props.onClick();
  const html=await f.settle();
  assert.equal(actions[0].firstPlayAttempt,true);
  assert.deepEqual(actions.map(a=>a.action),['prepare','arm_handoff',...(outcome==='interrupted'?[]:[outcome==='pending'?'pending_handoff':'release_handoff'])]);
  assert.equal(actions[1].attempt,'sheet');
  if(actions[2])assert.equal(actions[2].attempt,'sheet');
  if(outcome==='pending')assert.equal(actions[2].reference,'pending-play-token');
  if(outcome==='staleCancellation')assert.doesNotMatch(html,/Purchase cancelled/);
  f.cleanup();
 }
});
test('an ambiguous paid end, grace, or pending cross-platform checkout cannot offer the other store',async()=>{
 const other='google_play',source={has_subscription:true,can_switch_provider:false};
 for(const [account,billingSource,label] of [
  [{...ended,billing_current_period_end:'2099-01-01',subscription_status:'active',can_write:true,billing_cancel_at_period_end:true},source,/Active<\/span>/],
  [{...ended,grace_ends_at:'2099-01-01',subscription_status:'past_due'},source,/Grace period/],
  [ended,source,/Awaiting verification/],
  [{...ended,trial_ends_at:'2099-01-01',can_write:true},{has_subscription:false,previous_provider:'apple',checkout_pending:true,can_switch_provider:false},/Unconfirmed purchase/],
 ]){
  const f=panel({device:'apple',provider:other,language:'en',account,billingSource,api:async()=>({ok:true,json:async()=>({verified:false})})});
  const html=await f.settle();assert.match(html,label);assert.doesNotMatch(html,/>Subscribe<|>Change package<|>Free trial</);
  if(billingSource.checkout_pending){assert.match(html,/Previous subscription: <b>Apple App Store/);assert.match(html,/Checkout started with Google Play/);}
  f.cleanup();
 }
});

test('pending and uncertain results retain the checkout hold across platform changes',async()=>{
 for(const outcome of ['pending','unknown']){
  const actions=[];
  const f=panel({device:'google_play',provider:'google_play',language:'en',account:ended,billingSource:{has_subscription:true,management_provider:'google_play',source_ended:true,can_switch_provider:false},
   api:async(_,init)=>{const b=JSON.parse(init.body);actions.push(b.action);return {ok:true,json:async()=>b.action==='prepare'?{productId:'fixture',switchStartedAt:'exact',attempt:'exact-attempt'}:b.action==='arm_handoff'?{armed:true}:{pending:true}};},
   bridge:async()=>{if(outcome==='unknown')throw new Error('connection interrupted');return {pending:true};}});
  await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe').props.onClick();await f.settle();
  assert.deepEqual(actions,outcome==='pending'?['prepare','arm_handoff','pending_handoff']:['prepare','arm_handoff']);assert.equal(f.calls.filter(c=>c.action==='purchase').length,1);f.cleanup();
 }
});

test('TestFlight after an ended previous store can show its verified preview only while Apple has no live subscription',async()=>{
 const appleState={...testStoreState,reference:'7005'};
 for(const liveReceipt of [false,true]){
  const f=panel({device:'apple',provider:'apple',language:'en',account:ended,appleState,canCheckout:true,
   billingSource:{has_subscription:liveReceipt,previous_provider:'google_play',can_switch_provider:true}});
  const html=await f.settle();
  if(liveReceipt){assert.doesNotMatch(html,/Sandbox purchase/);assert.match(html,/Subscription ended/);}
  else{assert.match(html,/Sandbox purchase/);assert.match(html,/>Active</);}
  f.cleanup();
 }
});

test('continuing payment on the original device recovers existing store evidence before arming another sheet',async()=>{
 for(const variant of ['empty','expired','active','pending','unknown','stale-arm']){
  const actions=[];
  const f=panel({device:'google_play',provider:'google_play',language:'en',account:ended,
   billingSource:{has_subscription:false,previous_provider:'apple',checkout_pending:true,resume_checkout:true},
   api:async(_,init)=>{
    const b=JSON.parse(init.body);actions.push(b.action);
    if(b.action==='prepare')return {ok:true,json:async()=>({resumed:true,switchStartedAt:'epoch',attempt:'current',accountToken:'owner'})};
    if(b.action==='verify')return {ok:true,json:async()=>variant==='active'?{verified:true,status:'active'}:variant==='expired'?{verified:false,reason:'handoff_prior_epoch'}:{verified:false,reason:'superseded'}};
    assert.deepEqual([b.switchStartedAt,b.attempt],['epoch','current']);
    return {ok:true,json:async()=>({armed:variant!=='stale-arm',pending:true,released:true})};
   },bridge:async(action,args)=>{
    if(action==='restore'){assert.equal(args.accountToken,'owner');return variant==='pending'?{pending:true}:{purchases:['active','expired','unknown'].includes(variant)?[{reference:'receipt'}]:[]};}
    if(action==='finish')return {};
    assert.equal(action,'purchase');return {cancelled:true};
   }});
  await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Resume payment').props.onClick();await f.settle();
  const purchases=f.calls.filter(c=>c.action==='purchase').length;
  assert.equal(purchases,['empty','expired'].includes(variant)?1:0,variant);
  assert.equal(f.calls[1].action,'restore',variant);
  assert.deepEqual(actions,{
   empty:['prepare','arm_handoff','release_handoff'],expired:['prepare','verify','arm_handoff','release_handoff'],
   active:['prepare','verify','release_handoff'],pending:['prepare','pending_handoff'],unknown:['prepare','verify','release_handoff'],
   'stale-arm':['prepare','arm_handoff'],
  }[variant],variant);f.cleanup();
 }
});

test('an explicitly pending payment never offers another native sheet and remains recoverable',async()=>{
 const f=panel({provider:'apple',account:ended,language:'en',
  billingSource:{has_subscription:false,previous_provider:'google_play',checkout_pending:true,payment_pending:true,resume_checkout:true}});
 const html=await f.settle();assert.match(html,/>Restore purchases</);assert.doesNotMatch(html,/>Resume payment<|>Subscribe<|>Change package</);f.cleanup();
});

test('refresh distinguishes a held selection, real pending payment and cancelled pending purchase in either language',async()=>{
 for(const [language,unconfirmed,pending,cancelled] of [['en','The store has not confirmed a purchase','Awaiting approval or payment','Purchase cancelled'],['es','La tienda aún no ha confirmado el pago','Pendiente de aprobación o pago','Compra cancelada']]){
  const results=['checkout_unverified','payment_pending','pending_purchase_cancelled'];
  const f=panel({device:'google_play',provider:'google_play',account:ended,language,billingSource:{has_subscription:false,previous_provider:'lemon_squeezy',checkout_pending:true,resume_checkout:true},
   api:async(url)=>{assert.equal(url,'/api/billing/refresh');return {ok:true,json:async()=>({verified:false,reason:results.shift()})};}});
  await f.settle();
  for(const message of [unconfirmed,pending,cancelled]){
   f.nodes().find(n=>n.type==='button'&&n.props.children===(language==='en'?'Refresh status':'Actualizar estado')).props.onClick();
   const html=await f.settle();assert.ok(html.includes(message),message);
  }
  assert.equal(results.length,0);f.cleanup();
 }
});

test('fast Play confirmation supersedes the native pending callback for the exact receipt',async()=>{
 const actions=[];
 const f=panel({device:'google_play',language:'en',account:{subscription_status:'trialing'},
  bridge:async()=>({pending:true,pendingReference:'completed-play'}),
  api:async(_,init)=>{const body=JSON.parse(init.body);actions.push(body);
   return {ok:true,json:async()=>body.action==='prepare'?{switchStartedAt:'epoch',attempt:'sheet',productId:'basic',accountToken:'tenant'}
    :body.action==='arm_handoff'?{armed:true}:{pending:false,verified:true,status:'active'}};}});
 await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe').props.onClick();
 const html=await f.settle();
 assert.match(html,/Purchase verified/);assert.doesNotMatch(html,/Awaiting approval or payment/);
 assert.equal(actions[2].reference,'completed-play');f.cleanup();
});
test('owners of verified expired subscriptions can purchase the same native plan again',async()=>{
 for(const device of ['apple','google_play']){
  const actions=[];
  const f=panel({device,provider:device,language:'en',account:{...ended,billing_cycle:'month',plan_code:'basic'},
   billingSource:{has_subscription:true,can_switch_provider:true},
   bridge:async action=>{assert.equal(action,'purchase');return {cancelled:true};},
   api:async(_,init)=>{const b=JSON.parse(init.body);actions.push(b);
    return {ok:true,json:async()=>({accountToken:'account',productId:device==='apple'?'com.unomesa.basic.month':'basic'})};}});
  let html=await f.settle();assert.match(html,/Subscription ended/);assert.doesNotMatch(html,/Current plan/);
  const buy=f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe');assert.equal(buy.props.disabled,false);
  buy.props.onClick();html=await f.settle();
  assert.match(html,/Purchase cancelled/);assert.deepEqual(actions.map(a=>[a.action,a.plan,a.provider]),[['prepare','basic',device]]);
  f.cleanup();
 }
});

test('only a correlated Play pre-sheet rejection releases its exact new attempt',async()=>{
 for(const [code,tracked,releases,success] of [
  ['STORE_PLAY_SHEET_NOT_OPENED',true,true,true],['STORE_PLAY_SHEET_NOT_OPENED',true,true,false],
  ['STORE_NEEDS_RESTORE',true,false,false],['STORE_TIMEOUT',true,false,false],['',true,false,false],['STORE_PLAY_SHEET_NOT_OPENED',false,false,false],
 ]){
  const calls=[];
  const f=panel({device:'google_play',provider:'google_play',language:'en',account:ended,billingSource:{has_subscription:true,management_provider:'google_play',source_ended:true,can_switch_provider:false},
   bridge:async action=>{assert.equal(action,'purchase');throw new billingMessages.StoreBillingError(code,'Google Play did not open the payment sheet.');},
   api:async(_,init)=>{const b=JSON.parse(init.body);calls.push(b);
    const result=b.action==='prepare'?{productId:'basic',accountToken:'owner',attempt:'new-nonce',...(tracked?{switchStartedAt:'new-epoch'}:{})}
     :b.action==='arm_handoff'?{armed:true}:{released:success};
    return {ok:true,json:async()=>result};
   }});
  await f.settle();f.nodes().find(n=>n.type==='button'&&n.props.children==='Subscribe').props.onClick();
  const html=await f.settle();
  assert.deepEqual(calls.map(b=>b.action),['prepare',...(tracked?['arm_handoff']:[]),...(releases?['release_handoff']:[])]);
  if(releases){
   assert.equal(calls[2].attempt,'new-nonce');assert.equal(calls[2].switchStartedAt,'new-epoch');
   assert.match(html,success?/Google Play did not open/:/An operation is already in progress/);
  }
  f.cleanup();
 }
});

test('first Apple approval persists before leaving StoreKit, cancellation reopens checkout, and retries check locally without charging',async()=>{
 for(const result of ['pending','cancelled','armed-retry','pending-retry']){
  const actions=[],nativeCalls=[];
  const f=panel({language:'en',appleCurrent:true,bridge:async name=>{
   nativeCalls.push(name);
   return name==='restore'?{purchases:[]}:{[result]:true};
  },api:async(url,init)=>{
   const b=JSON.parse(init.body);actions.push(b);
   if(b.action==='prepare'){
    assert.equal(b.firstAppleSheet,true);
    const payload=result.endsWith('-retry')
     ? {restoreFirstApple:true,firstAppleState:result.split('-')[0]}
     : {firstAppleSheet:true};
    return {ok:true,json:async()=>({attempt:'6ea51193-d2bd-418a-ac32-22efa84340e2',accountToken:'stable',...payload})};
   }
   if(b.action==='inspect_handoff'){
    assert.equal(b.firstAppleSheet,true);return {ok:true,json:async()=>({challenge:'scoped-challenge',accountToken:'stable'})};
   }
   if(b.action==='abandon_handoff'){
    assert.equal(b.firstAppleSheet,true);assert.equal(b.challenge,'scoped-challenge');
    assert.equal(b.confirmedHistoryChecked,true);assert.equal(b.confirmedNoPayment,true);
    return {ok:true,json:async()=>({released:true})};
   }
   return {ok:true,json:async()=>({changed:true})};
  }});
  const click=label=>f.nodes().find(n=>n.type==='button'&&n.props.children===label).props.onClick();
  await f.settle();click('Subscribe');const html=await f.settle();
  if(result.endsWith('-retry')){
   assert.deepEqual(nativeCalls,['current']);
   assert.deepEqual(actions.map(b=>b.action),['prepare']);
   if(result==='armed-retry'){
    assert.match(html,/check its status here/);
    click('Check my Apple purchase history manually');await f.settle();
    const boxes=f.nodes().filter(n=>n.type==='input'&&n.props.type==='checkbox');assert.equal(boxes.length,2);
    for(const box of boxes)box.props.onChange({target:{checked:true}});
    await f.settle();click('Discard unpaid checkout');await f.settle();
    assert.deepEqual(actions.map(b=>b.action),['prepare','inspect_handoff','abandon_handoff']);
   }else{assert.match(html,/still needs to confirm the payment/);assert.doesNotMatch(html,/Check my Apple purchase history manually/);}
  }else{
   assert.deepEqual(nativeCalls,['purchase']);assert.deepEqual(actions.map(b=>b.action),
    ['prepare','arm_first_apple',result==='pending'?'pending_first_apple':'cancel_first_apple']);
   assert.match(html,result==='pending'?/still needs to confirm/:/Purchase cancelled/);
  }
  f.cleanup();
 }
});

test('reopening billing on web, Apple or Android shows an unresolved first Apple checkout without a second purchase button',async()=>{
 for(const device of [null,'apple','google_play'])for(const state of ['armed','pending']){
  const f=panel({device,language:'en',billingSource:{first_apple_state:state}});
  const html=await f.settle();assert.doesNotMatch(html,/>Subscribe</);
  if(device==='apple'){
   assert.match(html,/Restore purchases/);
   if(state==='armed')assert.match(html,/Check my Apple purchase history manually/);
   else{assert.match(html,/still needs to confirm the payment/);assert.doesNotMatch(html,/Check my Apple purchase history manually/);}
  }else{
   assert.match(html,/on the iPhone or iPad you used/);assert.doesNotMatch(html,/Check my Apple purchase history manually/);
  }
  f.cleanup();
 }
});
test('The Apple sales catalog contains exactly nine products and does not arm larger orders',async()=>{
 const f=server(),items=[];
 for(const branches of [1,2,3,4,5,95]){
  const r=await f.run('catalog',{branches});
  assert.equal(r.status,200);
  items.push(...r.body.products.map(p=>p.productId));
 }
 const expected=['advanced','basic','intermediate'].flatMap(name=>['month','year'].map(c=>'com.unomesa.'+name+'.'+c)).concat([2,3,4].map(n=>'com.unomesa.advanced.branches'+n+'.month'));
 assert.deepEqual(items.sort(),expected.sort());
 assert.equal((await f.run('prepare',{plan:'advanced',branches:5})).status,400);
 assert.deepEqual(f.writes,[]);
 assert.equal((await f.run('catalog',{provider:'google_play',branches:5})).body.products.length,1);
});

for(const language of ['en','es'])test('118 • '+language+' visible Apple plan choices, retained recovery and guarded purchases',async()=>{
 const account={can_write:false,subscription_status:'trialing',trial_ends_at:'2000-01-01',billing_current_period_end:null};
 for(const appleEntry of ['plans','unverified','pending']){
  const appleReadError=appleEntry==='unverified'?{cause:new billingMessages.StoreBillingError('STORE_APPLE_LOOKUP','internal',503)}:undefined;
  const f=panel({appleEntry,language,account,appleReadError});
  const html=await f.settle();
  assert.match(html,/data-apple-picker/);
  assert.match(html,/Basic/);assert.match(html,/Intermediate/);assert.match(html,/Advanced/);
  assert.match(html,/\$25.00/);
  assert.match(html,/Restore purchases|Restaurar compras/);
  assert.doesNotMatch(html,/Open subscription options|Ver opciones de suscripción|Check your connection|Revisa tu conexión|internal|Inactive|Inactiva/);
  assert.equal(/>Subscribe<|>Suscribirse</.test(html),appleEntry!=='pending');
  if(appleReadError)assert.match(html,/Actualizar estado|Refresh status/);
  assert.deepEqual(f.calls.map(c=>c.action),['catalog']);
  f.cleanup();
 }
 for(const provider of ['stripe','google_play','lemon_squeezy']){
  const f=panel({language,account,provider,appleEntry:'plans'});
  assert.doesNotMatch(await f.settle(),/data-apple-picker|>Subscribe<|>Suscribirse<|Available plans|Planes disponibles/);
  assert.equal(f.calls.length,0);f.cleanup();
 }
 const missing=panel({account,appleEntry:'plans',language,fail:true});
 const html=await missing.settle();
 assert.match(html,/App Store prices|precios del App Store/);
 assert.doesNotMatch(html,/>Subscribe<|>Suscribirse<|\$25.00|Check your connection|Revisa tu conexión/);
 missing.cleanup();
});
