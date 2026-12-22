const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto');
const {NextRequest}=require('next/server');
const rid='22222222-2222-4222-8222-222222222222',uid='11111111-1111-4111-8111-111111111111',aid='33333333-3333-4333-8333-333333333333';
function setup(){
 const now=Date.now(),past=new Date(now-86400000).toISOString(),future=new Date(now+86400000*25).toISOString();
 const user={id:uid,email:'owner@example.test',email_confirmed_at:past};
 const restaurant={id:rid,owner_id:uid,name:'Fixture',access_status:'active',subscription_status:'cancelled',plan_code:'intermediate',lemon_subscription_id:'20',lemon_customer_id:'30',stripe_subscription_id:null,billing_current_period_end:past,billing_cancel_at_period_end:true};
 const account={restaurant_id:rid,provider:'lemon_squeezy',mode:'live',owner_id:uid,external_subscription_id:'20',external_customer_id:'30'};
 const binding={id:aid,restaurant_id:rid,owner_id:uid,owner_email:user.email,store_id:'10',customer_id:'30',subscription_id:'20',order_id:'40',variant_id:'50',plan_code:'intermediate',billing_cycle:'month',created_at:past,expires_at:past};
 const db={v2_restaurants:[restaurant],v2_payment_accounts:[account],v2_lemon_checkouts:[binding],v2_members:[{restaurant_id:rid,user_id:uid,role:'admin',status:'activo'}],v2_billing_state:[{restaurant_id:rid,lease_token:'lease',pending_plan_change:null}],v2_branch_entitlements:[],v2_branches:[],v2_billing_events:[],v2_billing_source_history:[]};
 const resource=(type,id,attributes)=>({type,id,attributes:{test_mode:false,updated_at:past,...attributes}});
 const sub=resource('subscriptions','20',{store_id:10,customer_id:30,order_id:40,user_email:user.email,variant_id:50,status:'expired',cancelled:true,ends_at:past,renews_at:null,created_at:past,first_subscription_item:{price_id:60,quantity:1},urls:{customer_portal:'https://pay.unomesa.com/billing'}});
 const invoice=resource('subscription-invoices','70',{store_id:10,customer_id:30,subscription_id:20,currency:'USD',status:'paid',refunded:false,billing_reason:'initial'});
 const order=resource('orders','40',{store_id:10,customer_id:30,status:'paid'});
 const price=resource('prices','60',{variant_id:50,unit_price:4500,category:'subscription',scheme:'standard',renewal_interval_unit:'month',renewal_interval_quantity:1,setup_fee_enabled:false,usage_aggregation:null,package_size:1});
 const state={exempt:false,mfa:true,authenticated:true,allowRate:true,providerFails:false,applyFails:false,ignoreApply:false,locked:false,fetches:[],writes:[],applied:[],past,future,restaurant,account,binding,sub,invoice,order,price,db};
 function from(table){let filters=[],mode='read',values=null,one=false,count=false,limit=Infinity,sort=null;
  const q={select(cols,opts){count=opts?.count==='exact';return q},eq(k,v){filters.push(x=>x[k]===v);return q},is(k,v){assert.equal(v,null);filters.push(x=>x[k]==null);return q},neq(k,v){filters.push(x=>x[k]!==v);return q},or(expression){
    const checkoutFields=['checkout_id','checkout_url','customer_id','order_id'];
    const hold=checkoutFields.map(field=>field+'.not.is.null').join(',')+',expires_at.is.null,expires_at.gte.';
    if(expression.startsWith(hold)){
     const instant=Date.parse(JSON.parse(expression.slice(hold.length)));
     assert.ok(Number.isFinite(instant));
     filters.push(x=>checkoutFields.some(field=>x[field]!=null)||x.expires_at==null||Date.parse(x.expires_at)>=instant);
     return q;
    }
    const match=/^subscription_id\.is\.null,subscription_id\.neq\.(\d+)$/.exec(expression);assert.ok(match);filters.push(x=>x.subscription_id==null||x.subscription_id!==match[1]);return q},in(k,vs){filters.push(x=>vs.includes(x[k]));return q},gt(k,v){filters.push(x=>x[k]>v);return q},gte(k,v){filters.push(x=>x[k]>=v);return q},order(k,opts){sort={k,ascending:opts?.ascending};return q},limit(n){limit=n;return q},insert(v){mode='insert';values=v;return q},update(v){mode='update';values=v;return q},single(){one=true;return run()},maybeSingle(){one=true;return run()},then(resolve,reject){return run().then(resolve,reject)}};
  async function run(){let rows=(db[table]||[]).filter(x=>filters.every(f=>f(x)));if(sort)rows.sort((a,b)=>(a[sort.k]>b[sort.k]?1:-1)*(sort.ascending?1:-1));rows=rows.slice(0,limit);
   if(mode==='insert'){state.writes.push({table,mode,values});db[table].push({...values});rows=[values]}
   if(mode==='update' && state.dropCheckoutUpdate && table==='v2_lemon_checkouts' && values.checkout_url)return {data:null,error:null};
   if(mode==='update'){state.writes.push({table,mode,values});rows.forEach(x=>Object.assign(x,values))}
   return {data:one?(rows[0]?{...rows[0]}:null):rows.map(x=>({...x})),error:null,...(count?{count:rows.length}:{})};
  }return q;
 }
 const client={from,auth:{getUser:async()=>({data:{user:state.authenticated?user:null},error:null}),admin:{getUserById:async id=>({data:{user:id===user.id?user:null},error:null})}},rpc:async(name,args)=>{
  if(name==='v2_billing_exempt')return {data:state.exempt};
  if(name==='v2_take_rate_limit')return {data:state.allowRate};
  if(name==='v2_management_provider')return {data:state.managementProvider??account.provider};
  if(name==='v2_billing_acquire'){if(state.locked)return {data:null};state.locked=true;db.v2_billing_state[0].lease_token='lease';return {data:{lease_token:'lease',pending_plan_change:db.v2_billing_state[0].pending_plan_change}}}
  if(name==='v2_branch_apply_capacity'){state.capacity=args.p_capacity;return {data:null};}
  if(name==='v2_apply_payment_event'){
   assert.equal(state.locked,true);assert.equal(args.p_lease,'lease');assert.equal(args.p_restaurant,rid);
   assert.equal(args.p_subscription,'20');assert.equal(args.p_customer,'30');assert.equal(args.p_status,'cancelled');
   assert.equal(args.p_paid_until,null);assert.match(args.p_receipt,/^[a-f0-9]{64}$/);
   if(!state.ignoreApply)restaurant.subscription_status=args.p_status;
   return {data:!state.ignoreApply};
  }
  if(name==='v2_billing_mark_lemon_verified'){
   assert.equal(typeof args.p_was_paid,'boolean');
   assert.equal(state.locked,true);assert.equal(args.p_external,'20');assert.equal(args.p_restaurant,rid);assert.equal(args.p_mode,'live');assert.equal(args.p_lease,'lease');
   if(state.failMarker)return {error:{code:'08006'}};
   state.terminal=args.p_terminal;return {data:true};
  }
  if(name==='v2_pin_billing_provider')return {data:null};
  if(name==='v2_lemon_prepare_checkout'){
   assert.equal(state.locked,true);assert.equal(args.p_owner,uid);assert.equal(args.p_restaurant,rid);
   await from('v2_lemon_checkouts').insert({id:args.p_attempt,restaurant_id:rid,owner_id:uid,owner_email:args.p_email.toLowerCase(),created_at:new Date().toISOString(),
    store_id:args.p_store,variant_id:args.p_variant,plan_code:args.p_plan,billing_cycle:args.p_cycle,branch_quantity:args.p_branches,expires_at:args.p_expires});
   return {data:true};
  }
  if(name==='v2_billing_switch_checkout'){
   assert.equal(state.locked,true);assert.equal(args.p_restaurant,rid);assert.equal(args.p_owner,uid);
   assert.equal(args.p_old_provider,account.provider);assert.equal(args.p_old_external,account.external_subscription_id);
   assert.equal(args.p_provider,'lemon_squeezy');state.switches=(state.switches||0)+1;
   Object.assign(account,{provider:args.p_provider,external_subscription_id:null,external_customer_id:null,switch_started_at:new Date().toISOString()});
   return {data:true};
  }
  if(name==='v2_lemon_apply'){
   state.applied.push(args);if(state.applyFails)return {error:{code:'XX001'}};
   assert.equal(args.p_attempt,aid);assert.equal(args.p_lease,'lease');assert.equal(args.p_subscription,'20');assert.match(args.p_event,/^lemon_live_[a-f0-9]{64}$/);
   if(!state.ignoreApply){restaurant.subscription_status=args.p_status;if(args.p_status==='active')Object.assign(restaurant,{plan_code:binding.plan_code,billing_cycle:binding.billing_cycle});restaurant.billing_cancel_at_period_end=args.p_cancel_at_end;if(args.p_paid_until)restaurant.billing_current_period_end=args.p_paid_until;}
   return {data:true};
  }throw new Error('Unexpected RPC '+name);
 }};
 // Releasing the database lease is observable in the table update.
 const baseFrom=client.from;client.from=table=>{const q=baseFrom(table),update=q.update;q.update=v=>{if(table==='v2_billing_state'&&v.lease_token===null)state.locked=false;return update(v)};return q};
 const env={NEXT_PUBLIC_SUPABASE_URL:'https://fixture.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',NEXT_PUBLIC_SITE_URL:'https://www.unomesa.com',LEMON_SQUEEZY_MODE:'live',LEMON_SQUEEZY_STORE_ID:'10',LEMON_SQUEEZY_API_KEY:'fixture-key',LEMON_SQUEEZY_WEBHOOK_SECRET:'fixture-secret',LEMON_SQUEEZY_VARIANT_INTERMEDIATE_MONTHLY:'50'};
 async function fetch(url,opts){state.fetches.push({url,method:opts.method,body:opts.body?JSON.parse(opts.body):null});assert(url.startsWith('https://api.lemonsqueezy.com/v1/'));if(state.providerFails)return new Response('{}',{status:503});let data;const u=new URL(url),p=u.pathname.replace('/v1','');
  if(p==='/subscriptions/20'){
   if(opts.method==='PATCH' && state.planChangeTimeout)throw new Error('Lost provider response');
   if(opts.method==='PATCH'){
    const updated=JSON.parse(opts.body).data.attributes;
    Object.assign(sub.attributes,updated);
    if(updated.variant_id)sub.attributes.first_subscription_item.price_id=61;
    if(updated.cancelled===false)Object.assign(sub.attributes,{status:'active',ends_at:null,renews_at:future});
   }
   data=sub;
  }
  else if(p==='/subscription-items/99'){
   const attrs=JSON.parse(opts.body).data.attributes;sub.attributes.first_subscription_item.quantity=attrs.quantity;sub.attributes.first_subscription_item.updated_at=new Date().toISOString();invoice.attributes.created_at=new Date().toISOString();
   data=resource('subscription-items','99',{quantity:attrs.quantity});
  }
  else if(p==='/subscription-invoices'){assert.equal(u.searchParams.get('filter[subscription_id]'),'20');data=[invoice]}
  else if(p==='/prices/60')data=price;
  else if(p==='/prices/61')data=state.volumePrice;
  else if(p==='/orders/40')data=order;
  else if(p==='/variants/51')data=resource('variants','51',{product_id:80,status:'published'});
  else if(p==='/variants/50')data=resource('variants','50',{product_id:80,status:'published'});
  else if(p==='/products/80')data=resource('products','80',{store_id:10});
  else if(p==='/prices')data=[u.searchParams.get('filter[variant_id]')==='51'?state.volumePrice:price];
  else if(p==='/orders'){assert.equal(u.searchParams.get('filter[store_id]'),'10');assert.equal(u.searchParams.get('filter[user_email]'),user.email);data=state.recentOrders||[];}
  else if(p.startsWith('/checkouts/')){
   const id=p.slice('/checkouts/'.length),binding=db.v2_lemon_checkouts.find(x=>x.checkout_id===id);
   assert.ok(binding);
   data=resource('checkouts',id,{store_id:10,variant_id:binding.variant_id,expires_at:state.remoteExpiry||binding.expires_at,
    checkout_data:{custom:{mrmaa_checkout:binding.id,restaurant_id:binding.restaurant_id}}});
  }
  else if(p==='/checkouts'){assert.equal(opts.method,'POST');const body=JSON.parse(opts.body);assert.equal(body.data.attributes.checkout_options.skip_trial,true);data=resource('checkouts','90',{store_id:10,variant_id:50,expires_at:body.data.attributes.expires_at,preview:{currency:'USD',subtotal:4500,discount_total:0},url:'https://pay.unomesa.com/checkout/custom/fixture'})}
  else throw new Error('Unexpected provider request '+p);
  return Response.json({data});
 }
 const cache={};function load(file){file=path.resolve(file);if(cache[file])return cache[file].exports;const m={exports:{}};cache[file]=m;
  const src=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=name=>{
   if(name==='@supabase/supabase-js')return {createClient:()=>client};
   if(name==='@/lib/mfa')return {requireVerifiedMfa:async()=>{if(!state.mfa)throw new Error('MFA required')}};
   if(name==='./server-scale'||name==='@/lib/server-scale')return {RequestSafetyError:class extends Error{},readBoundedJson:request=>request.json(),readBoundedText:request=>request.text()};
   if(name.startsWith('@/'))return load(name.slice(2)+'.ts');
   if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));
   return require(name);
  };
  vm.runInNewContext(src,{exports:m.exports,module:m,require:req,process:{env},fetch,console:{error:()=>{},warn:()=>{}},Buffer,URL,URLSearchParams,Date,AbortSignal,setTimeout,clearTimeout,Response,Request});return m.exports;
 }
 const provider=load('lib/billing-provider.ts');
 state.offerAdvanced=()=>{
  env.LEMON_SQUEEZY_VARIANT_ADVANCED_MONTHLY='51';
  state.volumePrice=resource('prices','61',{...price.attributes,variant_id:51,unit_price:5500});
 };
 state.confirmTerminal=()=>load('lib/billing-lemon-terminal.ts').confirmLemonEnded(client,rid,state.account);
 state.dispatch=async(action='refresh',body={},headers={})=>{const req=new NextRequest('https://www.unomesa.com/api/billing/'+action,{method:'POST',headers:{authorization:'Bearer fixture-token',origin:'https://www.unomesa.com','content-type':'application/json',...headers},body:JSON.stringify({restaurant_id:rid,language:'es',plan:'intermediate',interval:'month',...body})});const response=await provider.dispatchBilling(action,req);return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')}};
 state.webhook=async(valid=true,checkout)=>{const raw=JSON.stringify({meta:{event_name:'subscription_updated',...(checkout?{custom_data:{mrmaa_checkout:checkout,restaurant_id:rid}}:{})},data:sub}),signature=crypto.createHmac('sha256','fixture-secret').update(raw).digest('hex');return provider.dispatchBillingWebhook(new NextRequest('https://www.unomesa.com/api/billing/webhook',{method:'POST',headers:{'x-signature':valid?signature:'0'.repeat(64)},body:raw}))};
 state.makeVolume=()=>{
  Object.assign(restaurant,{subscription_status:'active',plan_code:'advanced',billing_cycle:'month'});binding.plan_code='advanced';
  Object.assign(sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:future});
  Object.assign(sub.attributes.first_subscription_item,{id:99,updated_at:past});
  price.attributes.unit_price=5500;delete env.LEMON_SQUEEZY_VARIANT_INTERMEDIATE_MONTHLY;env.LEMON_SQUEEZY_VARIANT_ADVANCED_MONTHLY='50';env.LEMON_SQUEEZY_VARIANT_BRANCHES_MONTHLY='51';
  state.volumePrice=resource('prices','61',{...price.attributes,variant_id:51,scheme:'volume',tiers:[{last_unit:1,unit_price:5500,fixed_fee:0},{last_unit:'inf',unit_price:4500,fixed_fee:0}]});
 };
 state.changeBranches=async(extra={})=>{const r=await load('app/api/billing/branches/route.ts').POST(new NextRequest('https://www.unomesa.com/api/billing/branches',{method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify({restaurant_id:rid,branches:2,expected_capacity:1,confirmed:true,...extra})}));return {status:r.status,body:await r.json()}};
 return state;
}
test('an uncertain web plan change keeps the paid plan verifiable until Lemon confirms the new variant',async()=>{
 const x=setup();
 x.offerAdvanced();
 Object.assign(x.restaurant,{subscription_status:'active',billing_cycle:'month',billing_current_period_end:x.future});
 Object.assign(x.sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:x.future});
 const input={confirmed:true,plan:'advanced',expected_plan:'intermediate',expected_interval:'month'};
 x.planChangeTimeout=true;
 const change=await x.dispatch('change',input);
 assert.equal(change.body.code,'PLAN_CHANGE_PENDING',JSON.stringify(change.body));
 assert.equal(x.binding.variant_id,'50');
 x.price.attributes.unit_price=4000; // Existing pre-increase catalog price.
 assert.equal((await x.dispatch()).body.status,'active');
 assert.equal(x.db.v2_billing_state[0].pending_plan_change.variant_id,'51');
 // An interrupted change from the previous release may have pre-written the target.
 Object.assign(x.binding,{variant_id:'51',plan_code:'advanced'});
 x.invoice.attributes.customer_id=99;
 assert.equal((await x.webhook()).status,503);
 assert.equal(x.binding.variant_id,'51');
 x.invoice.attributes.customer_id=30;
 assert.equal((await x.webhook()).status,200);
 assert.equal(x.binding.variant_id,'50');
 assert.equal(x.binding.plan_code,'intermediate');
 assert.equal(x.db.v2_billing_state[0].pending_plan_change.variant_id,'51');
 assert.equal((await x.dispatch('change',input)).body.code,'PLAN_CHANGE_PENDING');
 assert.equal(x.fetches.filter(call=>call.method==='PATCH').length,1);
 x.sub.attributes.variant_id=51;
 x.sub.attributes.first_subscription_item.price_id=61;
 x.sub.attributes.first_subscription_item.updated_at=new Date().toISOString();
 Object.assign(x.invoice.attributes,{billing_reason:'updated',created_at:x.sub.attributes.first_subscription_item.updated_at});
 assert.equal((await x.webhook()).status,200);
 assert.equal(x.binding.variant_id,'51');
 assert.equal(x.db.v2_billing_state[0].pending_plan_change,null);
});
test('owner refresh reads provider proof and synchronizes an ended subscription before showing success',async()=>{
 const x=setup();x.restaurant.subscription_status='active';const r=await x.dispatch();assert.equal(r.status,200);assert.equal(r.body.verified,true);assert.equal(r.body.can_checkout,true);assert.equal(x.restaurant.subscription_status,'cancelled');assert.equal(r.cache,'no-store');assert.equal(x.applied.length,1);assert(x.fetches.every(x=>x.method==='GET'));assert.equal(x.locked,false);
 const receipt=x.applied[0].p_event;x.sub.attributes.urls.customer_portal+='?signature=rotated';await x.dispatch();assert.equal(x.applied[1].p_event,receipt,'signed portal URL rotation must not create a new reconciliation receipt');
});
test('cancelled subscription at or past its provider end date can use Pay now without a duplicate trial',async()=>{
 for(const status of ['expired','cancelled']){const x=setup();x.sub.attributes.status=status;const r=await x.dispatch('checkout');assert.equal(r.status,200,JSON.stringify(r.body));assert.match(r.body.url,/checkout/);assert.equal(x.fetches.filter(x=>x.method==='POST').length,1);assert.equal(x.restaurant.subscription_status,'cancelled','checkout itself does not activate access');assert.equal(x.locked,false);}
});
test('live subscriptions, future cancellations, unpaid, paused and unknown states cannot create duplicate subscriptions',async()=>{
 for(const status of ['active','on_trial','past_due','unpaid','paused','unknown','cancelled']){const x=setup();x.sub.attributes.status=status;x.sub.attributes.ends_at=x.future;const r=await x.dispatch('checkout');assert.equal(r.status,409,status);assert(!x.fetches.some(x=>x.method==='POST'));assert(!x.writes.some(x=>x.table==='v2_lemon_checkouts'));}
 const x=setup();x.sub.attributes.status='cancelled';x.sub.attributes.ends_at='invalid';assert.equal((await x.dispatch('checkout')).status,409);
});
test('stale UnoMesa state requires verified refresh then enables new checkout',async()=>{
 const x=setup();x.restaurant.subscription_status='active';assert.equal((await x.dispatch('checkout')).body.code,'SUBSCRIPTION_SYNC_REQUIRED');assert.equal((await x.dispatch()).body.verified,true);assert.equal((await x.dispatch('checkout')).status,200);
});
test('paid active invoices grant only verified future access; fully refunded payments never do',async()=>{
 const x=setup();Object.assign(x.sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:x.future});assert.equal((await x.dispatch()).body.status,'active');assert.equal(x.restaurant.billing_current_period_end,x.future);
 for(const where of ['invoice','order']){const x=setup();Object.assign(x.sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:x.future});x[where].attributes.status='refunded';const r=await x.dispatch();assert.equal(r.body.refunded,true);assert.equal(r.body.status,'cancelled');assert.equal(r.body.can_checkout,false);assert.equal(x.applied[0].p_paid_until,null);}
});
test('owner, tenant, MFA and request-origin gates reject before provider calls',async()=>{
 for(const alter of [x=>x.db.v2_members[0].role='gerente',x=>x.restaurant.owner_id='another-owner',x=>x.mfa=false,x=>x.authenticated=false]){const x=setup();alter(x);assert((await x.dispatch()).status>=400);assert.equal(x.fetches.length,0)}
 const x=setup();assert.equal((await x.dispatch('refresh',{}, {origin:'https://other.test'})).status,403);assert.equal(x.fetches.length,0);
 const y=setup();assert((await y.dispatch('refresh',{restaurant_id:'44444444-4444-4444-8444-444444444444'})).status>=400);assert.equal(y.fetches.length,0);
});
test('exempt accounts remain untouched and no-subscription accounts never claim provider verification',async()=>{
 const x=setup();x.exempt=true;const before=JSON.stringify(x.restaurant);assert.equal((await x.dispatch()).body.reason,'exempt');assert.equal(JSON.stringify(x.restaurant),before);assert.equal(x.fetches.length,0);assert.equal(x.applied.length,0);
 const y=setup();y.account.external_subscription_id=null;y.restaurant.lemon_subscription_id=null;const r=await y.dispatch();assert.equal(r.body.verified,false);assert.equal(r.body.reason,'no_subscription');assert.equal(y.fetches.length,0);
});
test('wrong provider bindings, invoice identity, mode, price and failed writes never claim success',async()=>{
 for(const alter of [x=>x.account.external_customer_id='999',x=>x.account.mode='test',x=>x.sub.id='999',x=>x.sub.attributes.customer_id=999,x=>x.sub.attributes.user_email='other@example.test',x=>x.invoice.attributes.subscription_id=999,x=>x.invoice.attributes.currency='MXN',x=>x.sub.attributes.test_mode=true,x=>x.price.attributes.unit_price=1,x=>x.providerFails=true,x=>x.applyFails=true]){const x=setup();alter(x);const r=await x.dispatch();assert(r.status>=400);assert.notEqual(r.body.verified,true);assert.equal(x.locked,false);}
 const x=setup();x.restaurant.subscription_status='active';x.ignoreApply=true;const r=await x.dispatch();assert.equal(r.status,409);assert.notEqual(r.body.verified,true);
});
test('webhooks keep signature validation and use the same proof checks as owner refresh',async()=>{
 const x=setup();assert.equal((await x.webhook(false)).status,400);assert.equal(x.fetches.length,0);assert.equal(x.applied.length,0);
 assert.equal((await x.webhook()).status,200);assert.equal(x.applied.length,1);assert(x.fetches.every(x=>x.method==='GET'));
 const y=setup();y.invoice.attributes.customer_id=999;assert.equal((await y.webhook()).status,503);assert.equal(y.applied.length,0);
});

test('browser payment claims cannot change the verified provider result',async()=>{
 const x=setup();const r=await x.dispatch('refresh',{status:'active',paid:true,verified:true,provider_status:'active',subscription_id:'999'});assert.equal(r.body.status,'cancelled');assert.equal(x.restaurant.subscription_status,'cancelled');assert(x.fetches.every(x=>x.method==='GET'));
});

test('a verified terminal Lemon subscription must match the restaurant, customer, store and mode',async()=>{
 const x=setup();
 assert.equal(await x.confirmTerminal(),true);
 for(const status of ['active','on_trial','paused','unpaid','past_due','unknown']){
  x.sub.attributes.status=status;
  assert.equal(await x.confirmTerminal(),false);
 }
 Object.assign(x.sub.attributes,{status:'cancelled',cancelled:true,ends_at:x.future});
 assert.equal(await x.confirmTerminal(),false);
 x.sub.attributes.ends_at=x.past;
 assert.equal(await x.confirmTerminal(),true);
 for(const mutate of [
  f=>f.binding.owner_id='foreign',f=>f.binding.restaurant_id='foreign',f=>f.account.external_customer_id='999',
  f=>f.restaurant.lemon_subscription_id='99',f=>f.binding.owner_email='foreign@example.test',
  f=>f.sub.attributes.store_id=42,f=>f.sub.attributes.customer_id=42,f=>f.sub.attributes.test_mode=true,f=>f.sub.id='999',f=>f.providerFails=true,
 ]){
  const f=setup();mutate(f);await assert.rejects(()=>f.confirmTerminal());
 }
 assert(x.fetches.every(c=>c.method==='GET'));
});
test('only a committed terminal snapshot marks the Lemon merchant contract as ended',async()=>{
 const x=setup();
 assert.equal((await x.dispatch()).status,200);assert.equal(x.terminal,true);
 Object.assign(x.sub.attributes,{status:'cancelled',ends_at:x.future});
 assert.equal((await x.dispatch()).status,200);assert.equal(x.terminal,false);
 x.sub.attributes.status='paused';
 assert.equal((await x.dispatch()).status,200);assert.equal(x.terminal,false);
 const stale=setup();stale.ignoreApply=true;stale.restaurant.subscription_status='active';
 assert.equal((await stale.dispatch()).status,409);assert.equal(stale.terminal,undefined);
});
test('a formerly paid Play restaurant retains its original provider when web checkout is retried',async()=>{
 const x=setup();
 Object.assign(x.restaurant,{lemon_subscription_id:null,lemon_customer_id:null});
 Object.assign(x.account,{provider:'google_play',external_subscription_id:'expired-original',external_customer_id:null});
 x.db.v2_lemon_checkouts=[];
 x.db.v2_store_purchases=[{restaurant_id:rid,mode:'live',provider:'google_play',external_id:'expired-original',
  is_ended:true,purchase_reference:'confirmed-reference',verified_until:new Date(Date.now()-90*86400000).toISOString()}];
 const savedAccount={...x.account},savedRestaurant={...x.restaurant};
 for(let retry=0;retry<2;retry++){
  const attempt=await x.dispatch('checkout');
  assert.equal(attempt.status,409,JSON.stringify(attempt.body));assert.equal(attempt.body.code,'STORE_OTHER_PROVIDER');
 }
 assert.equal(x.switches??0,0);assert.deepEqual(x.account,savedAccount);assert.deepEqual(x.restaurant,savedRestaurant);
 assert.equal(x.db.v2_lemon_checkouts.length,0);assert.equal(x.fetches.filter(c=>['POST','PATCH'].includes(c.method)).length,0);
});
test('a web reservation from before the provider lock cannot reopen a checkout for an Apple restaurant',async()=>{
 const x=setup();
 Object.assign(x.restaurant,{lemon_subscription_id:null,lemon_customer_id:null});
 Object.assign(x.account,{external_subscription_id:null,external_customer_id:null,switch_started_at:x.past});
 Object.assign(x.binding,{subscription_id:null,customer_id:null,order_id:null,checkout_id:'90',
  checkout_url:'https://pay.unomesa.com/checkout/custom/fixture',expires_at:x.future});
 x.managementProvider='apple';
 const attempt=await x.dispatch('checkout',{resume_checkout:true});
 assert.equal(attempt.status,409,JSON.stringify(attempt.body));
 assert.equal(attempt.body.code,'STORE_OTHER_PROVIDER');
 assert.deepEqual(x.fetches,[]);
 assert.deepEqual(x.writes,[]);
});
test('signed callbacks for archived web subscriptions and checkouts are acknowledged without applying to the current store',async()=>{
 for(const kind of ['bound','delayed-checkout','different-restaurant','different-mode','newer-checkout']){
  const x=setup();
  x.db.v2_billing_source_history.push({restaurant_id:kind==='different-restaurant'?'other':rid,provider:'lemon_squeezy',
   mode:kind==='different-mode'?'test':'live',external_subscription_id:kind==='bound'?'20':'19',
   retired_at:kind==='newer-checkout'?new Date(Date.parse(x.past)-1000).toISOString():x.future});
  if(kind==='delayed-checkout')x.binding.subscription_id=null;
  const r=await x.webhook(true,aid),body=await r.json();
  assert.equal(r.status,200,JSON.stringify(body));
  if(kind==='bound'||kind==='delayed-checkout'){
   assert.equal(body.reason,'retired_subscription');assert.equal(x.fetches.length,0);assert.equal(x.applied.length,0);assert.equal(x.terminal,undefined);
  }else assert.equal(x.applied.length,1);
 }
});
test('redelivering a signed event recovers a commit interrupted before publishing provider availability',async()=>{
 const x=setup();x.failMarker=true;
 assert.equal((await x.webhook()).status,503);
 assert.equal(x.applied.length,1);assert.equal(x.terminal,undefined);
 x.db.v2_billing_events.push({restaurant_id:rid,event_id:x.applied[0].p_event});
 x.failMarker=false;
 assert.equal((await x.webhook()).status,200);assert.equal(x.terminal,true);
 assert.equal(x.fetches.filter(c=>c.method==='POST'||c.method==='PATCH').length,0);
});

test('volume package changes use one quantity charge and grant slots only after verified invoice',async()=>{
 const x=setup();x.makeVolume();const changed=await x.changeBranches();assert.equal(changed.status,200,JSON.stringify(changed.body));assert.equal(x.capacity,undefined);
 const patches=x.fetches.filter(r=>r.method==='PATCH');assert.equal(patches.length,2);assert.equal(patches[0].body.data.attributes.disable_prorations,true);assert.equal(patches[1].body.data.attributes.quantity,2);assert.equal(patches[1].body.data.attributes.invoice_immediately,true);
 const refresh=await x.dispatch();assert.equal(refresh.status,200,JSON.stringify(refresh.body));assert.equal(x.capacity,2);assert.equal(x.db.v2_billing_state[0].pending_plan_change,null);
});
test('capacity changes preserve intent on uncertain delivery; a repeated request cannot charge twice',async()=>{
 const x=setup();x.makeVolume();assert.equal((await x.changeBranches()).status,200);const calls=x.fetches.filter(r=>r.method==='PATCH').length;
 assert.equal((await x.changeBranches()).status,409);assert.equal(x.fetches.filter(r=>r.method==='PATCH').length,calls);
});
test('invalid volume configuration, missing consent and stale quantity cannot change provider',async()=>{
 for(const mode of ['tiers','confirmation','stale']){const x=setup();x.makeVolume();if(mode==='tiers')x.volumePrice.attributes.tiers[1].unit_price=5500;
 const r=await x.changeBranches(mode==='confirmation'?{confirmed:false}:mode==='stale'?{expected_capacity:85}:{});assert(r.status>=400);assert(!x.fetches.some(r=>r.method==='PATCH'));}
});
test('a downgrade refuses to remove capacity occupied by unarchived locations',async()=>{
 const x=setup();x.makeVolume();x.db.v2_branches.push({root_id:rid,status:'active',restaurant_id:'child'});const r=await x.changeBranches({branches:1});assert.equal(r.status,409);assert(!x.fetches.some(r=>r.method==='PATCH'));
});
test('approved volume variant without quantity charge can be verified then confirmed separately',async()=>{
 const x=setup();x.makeVolume();await x.changeBranches();
 x.sub.attributes.first_subscription_item.quantity=1;x.db.v2_lemon_checkouts[0].variant_id='50';
 x.db.v2_billing_state[0].pending_plan_change.phase='variant';
 const before=x.fetches.filter(r=>r.method==='PATCH').length;
 const checked=await x.dispatch();assert.equal(checked.status,200,JSON.stringify(checked.body));assert.equal(x.capacity,1);
 assert.equal(x.db.v2_billing_state[0].pending_plan_change,null);assert.equal(x.fetches.filter(r=>r.method==='PATCH').length,before,'refresh cannot charge');
 const resumed=await x.changeBranches();assert.equal(resumed.status,200);assert.equal(x.fetches.filter(r=>r.method==='PATCH').length,before+1);
});
test('a final provider cancellation can start a fresh web purchase even inside the old checkout window',async()=>{
 const x=setup();
 x.binding.expires_at=x.future;
 const result=await x.dispatch('checkout');
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(x.fetches.filter(call=>call.url.endsWith('/checkouts')&&call.method==='POST').length,1);
 assert.equal(x.binding.subscription_id,'20');
 const another=setup();
 another.binding.expires_at=another.future;
 another.db.v2_lemon_checkouts.push({...another.binding,id:'earlier-attempt',checkout_id:'prior',created_at:'2000-01-01',subscription_id:null,checkout_url:'https://pay.unomesa.com/checkout/custom/earlier'});
 const repeated=await another.dispatch('checkout');
 assert.equal(repeated.body.url,'https://pay.unomesa.com/checkout/custom/earlier');
 assert(!another.fetches.some(call=>call.method==='POST'));
 const pending=setup();
 pending.binding.expires_at=pending.future;
 pending.binding.subscription_id='21';
 const blocked=await pending.dispatch('checkout');
 assert.equal(blocked.status,409);
 assert(!pending.fetches.some(call=>call.method==='POST'));
});

test('an imported, fully ended Lemon binding releases without a historical checkout or a new entitlement',async()=>{
 const x=setup();
 x.db.v2_lemon_checkouts=[];
 assert.equal((await x.dispatch()).body.can_checkout,true);
 assert.equal(await x.confirmTerminal(),true);
 assert.equal(x.terminal,true);
 assert.equal(x.applied.length,0);
 assert(!x.writes.some(w=>['v2_restaurants','v2_lemon_checkouts','v2_payment_accounts'].includes(w.table)));
 const stale=setup();
 stale.db.v2_lemon_checkouts=[];stale.restaurant.subscription_status='active';
 assert.equal((await stale.dispatch()).body.can_checkout,true);
 assert.equal(stale.restaurant.subscription_status,'cancelled');
 assert.equal(stale.terminal,true);
 for(const arrange of [
  f=>{f.sub.attributes.status='active'},
  f=>{f.restaurant.billing_current_period_end=f.future},
  f=>{f.restaurant.grace_ends_at=f.future},
  f=>{f.restaurant.subscription_status='active';f.ignoreApply=true},
  f=>{f.sub.attributes.user_email='different-owner@example.test'},
  f=>{f.db.v2_lemon_checkouts.push({...f.binding,restaurant_id:'different-restaurant'})},
 ]){
  const f=setup();f.db.v2_lemon_checkouts=[];arrange(f);
  assert.notEqual((await f.dispatch()).body.verified,true);
  assert.notEqual(f.terminal,true);
  assert.equal(f.applied.length,0);
 }
});

test('a confirmed Lemon expiration retires only its own unfulfilled plan request and allows rehire', async () => {
 const x = setup();
 x.offerAdvanced();
 Object.assign(x.restaurant, {subscription_status:'active', billing_cycle:'month', billing_current_period_end:x.future});
 Object.assign(x.sub.attributes, {status:'active', cancelled:false, ends_at:null, renews_at:x.future});
 x.planChangeTimeout = true;
 const change = await x.dispatch('change', {confirmed:true, plan:'advanced', expected_plan:'intermediate', expected_interval:'month'});
 assert.equal(change.body.code, 'PLAN_CHANGE_PENDING');
 const state = x.db.v2_billing_state[0];
 const intent = state.pending_plan_change;
 Object.assign(x.sub.attributes, {status:'cancelled', cancelled:true, ends_at:x.future});
 assert.equal((await x.dispatch()).body.can_checkout, false);
 assert.equal(state.pending_plan_change.id, intent.id);

 x.sub.attributes.ends_at = x.past;
 x.restaurant.billing_current_period_end = x.past;
 assert.equal((await x.webhook()).status, 200);
 assert.equal(state.pending_plan_change, null, 'the terminal contract can no longer fulfill this request');
 assert.equal(state.plan_change_next_at, undefined, 'retiring an unfulfilled request does not impose a plan-change cooldown');
 assert.equal(x.binding.plan_code, 'intermediate');
 assert.equal(x.terminal, true);
 assert.equal((await x.dispatch()).body.can_checkout, true);
 assert.equal((await x.dispatch('checkout')).status, 200);
 assert.equal(x.fetches.filter(call=>call.method==='PATCH').length, 1);
});

test('unsettled Lemon money and mismatched change requests do not release a restaurant or create another checkout', async () => {
 for (const [resource,status] of [['invoice','pending'], ['invoice','unknown'], ['order','pending'], ['order','fraudulent'], ['order','failed']]) {
  const x = setup();
  x[resource].attributes.status = status;
  assert.equal((await x.dispatch()).body.can_checkout, false, resource+' '+status);
  assert.equal(x.terminal, false);
  assert.equal(await x.confirmTerminal(), false);
  assert.equal((await x.dispatch('checkout')).status, 409);
  assert(!x.fetches.some(call=>call.method==='POST'));
  x.db.v2_lemon_checkouts = [];
  assert.notEqual((await x.dispatch()).body.can_checkout, true);
 }
 const x = setup();
 x.db.v2_billing_state[0].pending_plan_change = {id:'foreign', subscription_id:'999', binding_id:'other'};
 assert.equal((await x.dispatch()).body.can_checkout, false);
 assert.equal(x.db.v2_billing_state[0].pending_plan_change.id, 'foreign');
 assert.equal((await x.dispatch('checkout')).status, 409);
});

test('reactivating web renewal before its end retains the same plan and contract and a retry is idempotent', async () => {
 const x = setup();
 Object.assign(x.sub.attributes, {status:'cancelled', cancelled:true, ends_at:x.future});
 assert.equal((await x.dispatch()).body.status, 'active');
 assert.equal((await x.dispatch('resume', {confirmed:true})).body.requested, true);
 assert.equal((await x.dispatch('resume', {confirmed:true})).body.requested, true);
 assert.equal((await x.webhook()).status, 200);
 assert.equal(x.restaurant.billing_cancel_at_period_end, false);
 const changes=x.fetches.filter(call=>call.method==='PATCH');
 assert.equal(changes.length, 1);
 assert.deepEqual(changes[0].body.data.attributes, {cancelled:false});
 assert(!x.fetches.some(call=>call.method==='POST'));
 assert.equal(x.applied.at(-1).p_subscription, '20');
 const expired = setup();
 assert.equal((await expired.dispatch('resume', {confirmed:true})).status, 409);
 assert(!expired.fetches.some(call=>call.method==='PATCH'));
});

test('a stale active web screen cannot request a paid plan change on a contract that has stopped renewing', async () => {
 for(const remote of ['cancelled','expired','past_due','paused']) {
  const x=setup();
  x.offerAdvanced();
  Object.assign(x.restaurant,{subscription_status:'active',billing_cycle:'month',billing_current_period_end:x.future});
  Object.assign(x.sub.attributes,{status:remote,cancelled:remote==='cancelled',ends_at:x.future});
  const change=await x.dispatch('change',{confirmed:true,plan:'advanced',expected_plan:'intermediate',expected_interval:'month'});
  assert.equal(change.status,409,remote);
  assert.equal(x.fetches.filter(call=>call.method==='PATCH').length,0);
  assert.equal(x.db.v2_billing_state[0].pending_plan_change,null);
 }
});

test('a plan changed directly in the Lemon portal reconciles only on the existing paid contract', async () => {
 function portalChoice(){
  const x=setup();
  x.offerAdvanced();
  Object.assign(x.sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:x.future,variant_id:51});
  Object.assign(x.sub.attributes.first_subscription_item,{price_id:61,updated_at:x.past});
  Object.assign(x.restaurant,{subscription_status:'active',billing_current_period_end:x.future,billing_cycle:'month'});
  return x;
 }
 const x=portalChoice();
 assert.equal((await x.webhook()).status,200);
 assert.equal(x.binding.variant_id,'51');
 assert.equal(x.applied.at(-1).p_variant,'51');
 assert.equal(x.restaurant.plan_code,'advanced');
 assert.equal((await x.dispatch()).body.status,'active');
 assert(!x.fetches.some(call=>call.method==='PATCH'||call.method==='POST'));
 for(const invalidate of [
  y=>y.restaurant.lemon_subscription_id='21',
  y=>y.order.id='41',
  y=>y.sub.attributes.variant_id=999,
  y=>y.invoice.attributes.status='pending',
  y=>y.invoice.attributes.customer_id=31,
  y=>y.restaurant.lemon_updated_at=y.future,
  y=>y.sub.attributes.first_subscription_item.updated_at=y.future,
 ]){
  const y=portalChoice();invalidate(y);
  assert.equal((await y.webhook()).status,503);
  assert.equal(y.applied.length,0);
  assert.equal(y.binding.variant_id,'50');
  assert.equal(y.restaurant.plan_code,'intermediate');
 }
});

test('an accepted web upgrade waits for its own paid invoice and preserves the previous paid plan', async () => {
 const x=setup(); x.offerAdvanced();
 Object.assign(x.restaurant,{subscription_status:'active',billing_cycle:'month',billing_current_period_end:x.future});
 Object.assign(x.sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:x.future});
 const changedAt=new Date().toISOString();
 x.sub.attributes.first_subscription_item.updated_at=changedAt;
 const result=await x.dispatch('change',{confirmed:true,plan:'advanced',expected_plan:'intermediate',expected_interval:'month'});
 assert.equal(result.status,200);
 assert.equal(result.body.pending,true);
 assert.equal(x.binding.variant_id,'50');
 assert.equal(x.restaurant.plan_code,'intermediate');
 x.invoice.attributes.status='pending';
 assert.notEqual((await x.dispatch()).body.verified,true);
 assert.equal(x.restaurant.subscription_status,'active');
 assert.equal(x.restaurant.billing_current_period_end,x.future);
 Object.assign(x.invoice.attributes,{status:'paid',billing_reason:'updated',created_at:changedAt,updated_at:changedAt});
 assert.equal((await x.webhook()).status,200);
 assert.equal(x.restaurant.plan_code,'advanced');
 assert.equal(x.db.v2_billing_state[0].pending_plan_change,null);
 assert.equal(x.fetches.filter(call=>call.method==='PATCH').length,1);
});

test('a deferred web downgrade keeps the previous plan until Lemon changes the effective variant and respects capacity', async () => {
 const x=setup(); x.offerAdvanced();
 Object.assign(x.restaurant,{subscription_status:'active',plan_code:'advanced',billing_cycle:'month',billing_current_period_end:x.future});
 Object.assign(x.binding,{plan_code:'advanced',variant_id:'51'});
 Object.assign(x.sub.attributes,{status:'active',cancelled:false,ends_at:null,renews_at:x.future,variant_id:51});
 x.sub.attributes.first_subscription_item.price_id=61;
 const change={confirmed:true,plan:'intermediate',expected_plan:'advanced',expected_interval:'month'};
 const members=x.db.v2_members;
 for(let i=0;i<5;i++)members.push({restaurant_id:rid,user_id:'seat'+i,role:'staff',status:'invitado'});
 assert.equal((await x.dispatch('change',change)).body.code,'PLAN_USER_LIMIT');
 assert(!x.fetches.some(call=>call.method==='PATCH'));
 members.at(-1).status='inactivo';
 x.planChangeTimeout=true;
 assert.equal((await x.dispatch('change',change)).body.code,'PLAN_CHANGE_PENDING');
 assert.equal((await x.dispatch()).body.status,'active');
 assert.equal(x.restaurant.plan_code,'advanced','the requested target alone cannot remove paid rights');
 // Here Lemon delivers the effective, lower-priced variant. The existing paid end covers it.
 x.sub.attributes.variant_id=50;
 x.sub.attributes.first_subscription_item.price_id=60;
 assert.equal((await x.webhook()).status,200);
 assert.equal(x.restaurant.plan_code,'intermediate');
 assert.equal(x.capacity,1);
 assert.equal(members.length,6);
 assert.equal(x.restaurant.billing_current_period_end,x.future);
 assert.equal(x.db.v2_billing_state[0].pending_plan_change,null);
});

test('Lemon retries an expired checkout only when UnoMesa never published its URL',async()=>{
 function abandoned(x,fields={}){
  const row={id:'older-unlinked',restaurant_id:rid,owner_id:uid,owner_email:'owner@example.test',
   store_id:'10',variant_id:'50',plan_code:'intermediate',billing_cycle:'month',created_at:x.past,expires_at:x.past,...fields};
  x.db.v2_lemon_checkouts.push(row);
  return row;
 }
 const original=setup(),first=abandoned(original);
 const before={...first};
 const retried=await original.dispatch('checkout');
 assert.equal(retried.status,200,JSON.stringify(retried.body));
 assert.match(retried.body.url,/checkout/);
 assert.deepEqual(first,before,'A new offer does not edit or erase the old attempt');
 assert.equal(original.fetches.filter(call=>call.method==='POST').length,1);

 for(const fields of [
  {checkout_id:'provider-id'},
  {checkout_url:'https://pay.unomesa.com/checkout/custom/older'},
  {order_id:'provider-order'},
  {customer_id:'provider-customer'},
  {checkout_id:'provider-id',checkout_url:'https://pay.unomesa.com/checkout/custom/older'},
  {expires_at:null},
  {expires_at:'9999-12-31T23:59:59Z'},
 ]){
  const x=setup(),row=abandoned(x,fields),beforeRetry={...row};
  const blocked=await x.dispatch('checkout');
  assert.equal(blocked.body.code,'WEB_CHECKOUT_REVIEW',JSON.stringify(fields));
  assert.deepEqual(row,beforeRetry);
  assert.equal(x.fetches.filter(call=>call.method==='POST').length,0);
 }

 const many=setup();
 abandoned(many,{checkout_id:'older-issued',created_at:'2000-01-01T00:00:00Z'});
 for(let i=0;i<8;i++)abandoned(many,{id:'unpublished-'+i});
 assert.equal((await many.dispatch('checkout')).body.code,'WEB_CHECKOUT_REVIEW');
 assert.equal(many.fetches.filter(call=>call.method==='POST').length,0,'unpublished rows cannot hide an older issued link');
});

test('Lemon keeps a new checkout URL private until it confirms the saved row',async()=>{
 const x=setup();
 x.dropCheckoutUpdate=true;
 const unresolved=await x.dispatch('checkout');
 assert.equal(unresolved.body.code,'WEB_CHECKOUT_REVIEW');
 assert.equal(unresolved.body.url,undefined);
 assert.equal(x.fetches.filter(call=>call.method==='POST').length,1);
 assert.equal(x.db.v2_lemon_checkouts.at(-1).checkout_url,undefined);
 const safeHold=await x.dispatch('checkout');
 assert.equal(safeHold.body.code,'WEB_CHECKOUT_REVIEW');
 assert.equal(x.fetches.filter(call=>call.method==='POST').length,1);
});
