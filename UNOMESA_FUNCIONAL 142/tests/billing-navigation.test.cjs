const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function setup(native=false){
 const target=new EventTarget(),sent=[],navigations=[],timers=new Map(),tabs=[];let timer=0;
 const tab={closed:false,opener:target,document:{title:'',createElement:()=>({style:{}}),body:{append:()=>{}}},location:{replace:url=>tabs.push(url)}};
 Object.assign(target,{location:{assign:url=>navigations.push(url)},open:()=>tab});
 if(native)Object.assign(target,{__unomesaNativeBilling:1,webkit:{messageHandlers:{unomesa:{postMessage:body=>sent.push(body)}}}});
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/billing-navigation.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:name=>{assert.equal(name,'./stripe-destination');return require('./helpers/load-ts.cjs')('lib/stripe-destination.ts');},window:target,navigator:{userAgent:native?'UnoMesa-iOS/1.0.14':'test-browser'},URL,crypto:require('node:crypto').webcrypto,setTimeout:fn=>{timers.set(++timer,fn);return timer},clearTimeout:id=>timers.delete(id),Error,Promise});
 return {...exports,target,sent,navigations,timers,tabs,tab,event:(status,id)=>target.dispatchEvent(new CustomEvent('unomesa:billing-open',{detail:{status,requestId:id}}))};
}
test('only configured HTTPS billing domains can be opened, never credential-bearing or lookalike URLs',()=>{
 const x=setup();for(const host of ['pay.unomesa.com','pay.mrmaa.com','unomesa.lemonsqueezy.com','app.lemonsqueezy.com'])assert(x.paymentURL('https://'+host+'/billing?signature=fixture'));
 for(const url of ['http://pay.unomesa.com','https://pay.unomesa.com.evil.test','https://a.b.lemonsqueezy.com','https://user:pass@pay.unomesa.com','https://pay.unomesa.com:444','javascript:alert(1)'])assert.throws(()=>x.paymentURL(url));
});
test('browser keeps its original page and disowns the reserved tab before opening external billing',async()=>{
 const x=setup();assert.equal(x.reserveBillingWindow(false),x.tab);assert.equal(x.tab.opener,null);
 assert.equal(await x.openBilling('https://pay.unomesa.com/billing',x.tab),'tab');assert.deepEqual(x.tabs,['https://pay.unomesa.com/billing']);assert.deepEqual(x.navigations,[]);
});
test('blocked or already closed tabs never replace the authenticated page',async()=>{
 const x=setup();assert.equal(await x.openBilling('https://pay.unomesa.com/billing',null),'blocked');x.tab.closed=true;assert.equal(await x.openBilling('https://pay.unomesa.com/billing',x.tab),'blocked');assert.deepEqual(x.navigations,[]);
});
test('mobile clients cannot open a web purchase using a bridge, a new tab or legacy navigation', async()=>{
 for(const x of [setup(true),setup(false),setup(false)]) {
  if(!x.target.webkit)x.target.__unomesaStoreBilling='apple';
  for(const provider of ['apple','google_play']){
   x.target.__unomesaStoreBilling=provider;
   assert.equal(x.reserveBillingWindow(false),null);
   await assert.rejects(x.openBilling('https://pay.unomesa.com/billing',x.tab));
   assert.deepEqual(x.sent,[]);assert.deepEqual(x.navigations,[]);assert.deepEqual(x.tabs,[]);assert.equal(x.timers.size,0);
  }
 }
});
test('115: managed checkout navigates the reserved tab only on the web',async()=>{
 const url='https://checkout.stripe.com/g/pay/cs_live_example#encoded%3Dfragment';
 const x=setup(),tab=x.reserveBillingWindow(false);
 assert.equal(await x.openBilling(url,tab),'tab');
 assert.deepEqual(x.tabs,[url]);assert.deepEqual(x.navigations,[]);
 for(const provider of ['apple','google_play']) {
  const native=setup();native.target.__unomesaStoreBilling=provider;
  await assert.rejects(native.openBilling(url,native.tab));
  assert.deepEqual(native.tabs,[]);
 }
});
