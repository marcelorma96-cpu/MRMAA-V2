const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const exportsObject={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/subscription-management.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:exportsObject});
const {subscriptionManagement:manage}=exportsObject;

test('web checkout and management stay on the website for web-origin subscriptions',()=>{
 assert.equal(manage('lemon_squeezy',null).href,'https://www.unomesa.com/login?billing=manage');
 for(const device of [null,'apple','google_play'])assert.equal(manage('lemon_squeezy',device,true),null);
});
test('store purchases use native management on the matching device and their original store elsewhere',()=>{
 for(const provider of ['apple','google_play'])for(const device of [null,'apple','google_play']){
  const action=manage(provider,device);
  if(device==='apple'&&provider==='google_play'){assert.equal(action,null);continue;}
  assert.equal(action.provider,provider);
  if(provider===device)assert.equal(action.kind,'native');
  else {assert.equal(action.kind,'link');assert.equal(new URL(action.href).host,provider==='apple'?'apps.apple.com':'play.google.com');}
 }
});
test('missing or unknown purchase origin never invents a store or a management destination',()=>{
 for(const provider of [null,'','unknown','javascript:alert(1)'])for(const device of [null,'apple','google_play'])assert.equal(manage(provider,device),null);
});

function renderPanel(provider,device,account={},billingSource={}) {
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const local=file=>{const out={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:out,process});return out;};
 const modules={
  react:React,'react/jsx-runtime':require('react/jsx-runtime'),
  '@/lib/session-verification':local('lib/session-verification.ts'),'@/lib/initial-read':local('lib/initial-read.ts'),'@/lib/supabase':{supabase:{}},'./app-preferences':{useAppPreferences:()=>({language:'es'})},
  './use-trial-days':{useTrialDays:local('lib/billing-presentation.ts').trialDaysRemaining},
  '@/lib/store-billing-message':local('lib/store-billing-message.ts'),'@/lib/legal-routes':local('lib/legal-routes.ts'),
  '@/lib/plans':local('lib/plans.ts'),'@/lib/billing-presentation':local('lib/billing-presentation.ts'),
  '@/lib/store-native':{nativeStore:()=>device,nativeShell:()=>!!device},
  '@/lib/apple-store-session':{supportsAppleStoreState:()=>false},
  '@/lib/store-catalog':{},'@/lib/subscription-management':exportsObject,
  './store-billing.module.css':{default:new Proxy({},{get:(_,key)=>key})},
 };
 const out={};const source=fs.readFileSync('components/store-billing-panel.tsx','utf8')+'\nexport {StoreBillingPanel};';
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports:out,require:id=>{assert.ok(id in modules,id);return modules[id];}});
 return renderToStaticMarkup(React.createElement(out.StoreBillingPanel,{restaurantId:'fixture',provider,billingSource,mode:'live',canCheckout:billingSource.can_checkout===true,reload:async()=>{},beginAction:()=>()=>{},account:{is_owner:true,trial_exempt:false,can_write:true,plan_code:'basic',...account}}));
}
test('the native subscription panel identifies the original web provider without linking to another checkout',()=>{
 for(const device of ['apple','google_play']){
  const html=renderPanel('lemon_squeezy',device);
  assert.match(html,/web de UnoMesa/);assert.match(html,/se administra desde la web de UnoMesa/);assert.doesNotMatch(html,/unomesa.com|billing=manage|Abra unomesa/);
  assert.match(html,/exclusivamente con el proveedor original/);
  assert.doesNotMatch(html,/login\?billing=manage|Gestionar en la web|Restaurar compras|>Suscribirse</);
 }
});
test('the real panel uses native management only for the original store on that platform',()=>{
 for(const provider of ['apple','google_play'])for(const device of [null,'apple','google_play']){
  const html=renderPanel(provider,device);
  if(device==='apple'&&provider==='google_play'){assert.match(html,/tienda original/);assert.doesNotMatch(html,/play.google.com|>Suscribirse<|>Gestionar suscripción</);continue;}
  if(provider===device)assert.match(html,/<button[^>]*>Gestionar suscripción<\/button>/);
  else assert.match(html,new RegExp('href="'+(provider==='apple'?'https://apps.apple.com/account/subscriptions':'https://play.google.com/store/account/subscriptions')+'"'));
 }
});
test('non-owners and complimentary accounts cannot see billing actions',()=>{
 for(const provider of ['lemon_squeezy','apple','google_play'])for(const account of [{is_owner:false},{trial_exempt:true}]){
  const html=renderPanel(provider,'apple',account);
  assert.doesNotMatch(html,/Gestionar en la web|Gestionar suscripción|Gestionar con|Restaurar compras|Actualizar estado/);
 }
});

test('verified expiry leaves a secondary path to the old store on every device',()=>{
 const ended={can_write:false,subscription_status:'cancelled',billing_current_period_end:'2000-01-01'};
 for(const provider of ['apple','google_play'])for(const device of [null,'apple','google_play']){
  const html=renderPanel(provider,device,ended,{has_subscription:true,can_switch_provider:true,can_checkout:true});
  const store=provider==='apple'?'Apple':'Google Play';
  if(device==='apple'&&provider==='google_play'){assert.match(html,/tienda original/);assert.doesNotMatch(html,/play.google.com|>Suscribirse<|Renueva la suscripción/);continue;}
  const element=provider===device?'button':'a';
  assert.match(html,new RegExp('<'+element+'[^>]*class="secondary"[^>]*>Ver suscripciones de '+store+'</'+element+'>'));
  assert.doesNotMatch(html,/>Gestionar suscripción<|>Gestionar con (Apple|Google Play)</);
 }
});
test('cancelling renewal preserves the active management action through the paid period',()=>{
 const paid={subscription_status:'active',billing_current_period_end:'2099-01-01',billing_cancel_at_period_end:true};
 for(const provider of ['apple','google_play']){
  const html=renderPanel(provider,provider,paid,{has_subscription:true,can_switch_provider:false});
  assert.match(html,/Renovación automática desactivada/);
  assert.match(html,/<button[^>]*>Gestionar suscripción<\/button>/);
 }
});

test('iOS limits selectable locations to the submitted catalog, keeping Android unchanged',()=>{
 const html=renderPanel(null,'apple');
 assert.deepEqual(Array.from(html.matchAll(/aria-label="(\d+) sucursal(?:es)?"/g),match=>Number(match[1])),[1,2,3,4]);
 assert.doesNotMatch(html,/type="number"/);
 assert.match(renderPanel(null,'google_play'),/max="95"/);
});
