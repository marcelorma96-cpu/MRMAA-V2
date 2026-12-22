const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {NextRequest,NextResponse}=require('next/server');
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',actor='00000000-0000-4000-8000-000000000011',shared='00000000-0000-4000-8000-000000000012',foreign='00000000-0000-4000-8000-000000000013',unlinked='00000000-0000-4000-8000-000000000014';
function fixture(options={}){
 const rows=[{restaurant_id:A,user_id:actor,role:options.actorRole||'administrador',status:'activo'},
  {restaurant_id:A,user_id:shared,role:options.targetRole||'gerente',status:'activo'},
  ...options.onlyLocal?[]:[{restaurant_id:B,user_id:shared,role:'lectura',status:'activo'}],
  {restaurant_id:B,user_id:foreign,role:'administrador',status:'activo'}];
 const calls=[],authUsers=new Set([actor,shared,foreign,unlinked]);let targetRead=false;
 const admin={auth:{getUser:async()=>({data:{user:options.invalidSession?null:{id:actor}},error:options.invalidSession?{message:'Invalid'}:null}),admin:{deleteUser:async id=>{calls.push({operation:'deleteAuth',id});authUsers.delete(id);return{error:null}}}},
  rpc:async()=>({data:true,error:null}),from(table){const filters=[],state={operation:'select',columns:'',options:{}};
   const q={select(columns,queryOptions){state.columns=columns;state.options=queryOptions||{};return q},eq(k,v){filters.push([k,'eq',v]);return q},neq(k,v){filters.push([k,'neq',v]);return q},in(k,v){filters.push([k,'in',v]);return q},delete(){state.operation='delete';return q},limit(){return q},single(){return finish(true)},maybeSingle(){return finish(true)},then(resolve,reject){return finish(false).then(resolve,reject)}};
   async function finish(single){
    calls.push({table,...state,filters:filters.map(x=>[...x])});
    if(table!=='v2_members')throw Error('No cross-account/global cleanup query expected: '+table);
    const isTarget=state.columns==='user_id,role,status';
    if(isTarget&&options.targetError)return {data:options.targetDataAndError?rows.find(r=>r.user_id===shared&&r.restaurant_id===A):null,error:{message:'Lookup unavailable'}};
    if(state.options.count&&options.countError)return{count:null,error:{message:'Count unavailable'}};
    if(state.operation==='delete'&&targetRead&&options.changeBeforeDelete){const row=rows.find(r=>r.restaurant_id===A&&r.user_id===shared);if(row)row.role='administrador';}
    const selected=rows.filter(r=>filters.every(([k,op,v])=>op==='eq'?r[k]===v:op==='neq'?r[k]!==v:v.includes(r[k])));
    if(isTarget)targetRead=true;
    if(state.operation==='delete'){if(options.deleteError)return{data:null,error:{message:'Delete unavailable'}};for(const r of selected)rows.splice(rows.indexOf(r),1);return{data:selected.map(r=>({user_id:r.user_id})),error:null};}
    if(state.options.count)return{count:selected.length,error:null};
    return{data:single?selected[0]||null:selected,error:single&&!selected.length?{code:'PGRST116',message:'No row'}:null};
   }
   return q;
  }};
 const m={exports:{}},deps={
  '@/lib/team-access-server':{},'@/lib/user-message':{userMessage:e=>e.message},'@/lib/mfa':{requireVerifiedMfa:async()=>{if(options.mfaDenied)throw Error('MFA required')}},'@/lib/site-origin':{siteOrigin:()=> 'https://www.unomesa.com'},'next/server':{NextResponse},'@/lib/permissions':{permissionsFor:(r,s)=>({isAdmin:['administrador','admin'].includes(r)&&s==='activo'})},'@supabase/supabase-js':{createClient:()=>admin},'@/lib/email-language':{},'@/lib/server-scale':{takeDistributedRateLimit:async()=>{},readBoundedJson:r=>r.json(),RequestSafetyError:class extends Error{}}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/api/users/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:m,exports:m.exports,require:id=>deps[id]||require(id),process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'}},Date,URL,Error,Buffer});
 return {rows,calls,authUsers,run:(id=shared,restaurant=A)=>m.exports.DELETE(new NextRequest('https://www.unomesa.com/api/users',{method:'DELETE',headers:{authorization:'Bearer synthetic','x-unomesa-restaurant':restaurant,'content-type':'application/json'},body:JSON.stringify({user_id:id})}))};
}

test('an unrelated Auth user with no business cannot be deleted by a restaurant administrator',async()=>{
 const f=fixture(),before=JSON.stringify(f.rows);assert.equal((await f.run(unlinked)).status,400);
 assert.equal(JSON.stringify(f.rows),before);assert(f.authUsers.has(unlinked));assert(!f.calls.some(c=>c.operation==='delete'||c.operation==='deleteAuth'));
});
test('a foreign business member and a forged context restaurant are rejected before any mutation',async()=>{
 for(const request of [[foreign,A],[shared,B]]){const f=fixture(),before=JSON.stringify(f.rows);assert.equal((await f.run(...request)).status,400);assert.equal(JSON.stringify(f.rows),before);assert(!f.calls.some(c=>c.operation==='delete'||c.operation==='deleteAuth'));}
});
test('removing an authorized membership changes only that restaurant and always preserves the shared identity',async()=>{
 const f=fixture();assert.equal((await f.run()).status,200);
 assert(!f.rows.some(r=>r.user_id===shared&&r.restaurant_id===A));assert(f.rows.some(r=>r.user_id===shared&&r.restaurant_id===B));assert(f.authUsers.has(shared));
 assert(!f.calls.some(c=>c.operation==='deleteAuth'));
 const deletion=f.calls.find(c=>c.operation==='delete');assert.deepEqual(deletion.filters,[['restaurant_id','eq',A],['user_id','eq',shared],['role','eq','gerente'],['status','eq','activo']]);
});
test('removing the last authorized membership preserves Auth instead of racing another business that may link it',async()=>{
 const f=fixture({onlyLocal:true});assert.equal((await f.run()).status,200);assert(!f.rows.some(r=>r.user_id===shared));assert(f.authUsers.has(shared));assert(!f.calls.some(c=>c.operation==='deleteAuth'));
});
test('missing, failed or inconsistent membership lookups fail closed',async()=>{
 for(const options of [{targetError:true},{targetError:true,targetDataAndError:true}]){const f=fixture(options),before=JSON.stringify(f.rows);assert.equal((await f.run()).status,400);assert.equal(JSON.stringify(f.rows),before);assert(!f.calls.some(c=>c.operation==='delete'||c.operation==='deleteAuth'));}
});
test('concurrent permission changes prevent deletion and are not reported as a successful removal',async()=>{
 const f=fixture({changeBeforeDelete:true});assert.equal((await f.run()).status,400);assert(f.rows.some(r=>r.user_id===shared&&r.restaurant_id===A&&r.role==='administrador'));assert(f.authUsers.has(shared));
});
test('failed administrator counts and delete errors preserve access and identity',async()=>{
 for(const options of [{targetRole:'administrador',countError:true},{deleteError:true}]){const f=fixture(options),before=JSON.stringify(f.rows);assert.equal((await f.run()).status,400);assert.equal(JSON.stringify(f.rows),before);assert(f.authUsers.has(shared));}
});
test('invalid sessions, MFA failures, non-admin roles and self-removal cannot reach a delete',async()=>{
 for(const options of [{invalidSession:true},{mfaDenied:true},{actorRole:'gerente'}]){const f=fixture(options),before=JSON.stringify(f.rows);assert.equal((await f.run()).status,400);assert.equal(JSON.stringify(f.rows),before);assert(!f.calls.some(c=>c.operation==='delete'));}
 const f=fixture();assert.equal((await f.run(actor)).status,400);assert(!f.calls.some(c=>c.operation==='delete'));
});

function loadRoute(file,dependencies){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:m,exports:m.exports,require:id=>dependencies[id]||require(id),process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'}},Date,URL,Error,Buffer});return m.exports;}
function request(path,body,headers={}){return new NextRequest('https://www.unomesa.com'+path,{method:'POST',headers:{authorization:'Bearer synthetic','content-type':'application/json',...headers},body:JSON.stringify(body)});}
test('products cannot be edited by swapping the business ID or submitting a product ID from another business',async()=>{
 const rows=[{id:'product-a',restaurant_id:A,name:'Menu A',price:50},{id:'product-b',restaurant_id:B,name:'Menu B private',price:80}],mutations=[];
 let account={id:A,can_write:true,sandbox_session:true},commercial=false;
 const client={auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},rpc:async(name,args)=>{
  if(name==='v2_effective_membership')return {data:args.p_restaurant===A?{role:'administrador',status:'activo'}:null,error:null};
  assert.equal(args.p_restaurant,A);
  if(name==='v2_application_access')return {data:account,error:null};
  assert.equal(name,'v2_billing_can_write');return {data:commercial,error:null};
 },from:table=>{
  assert.equal(table,'v2_quote_products');let updates,filters=[];const q={update(value){updates=value;return q},eq(k,v){filters.push([k,v]);return q},select(){return q},async maybeSingle(){const row=rows.find(r=>filters.every(([k,v])=>r[k]===v));if(row){Object.assign(row,updates);mutations.push(row.id);}return{data:row||null,error:null}}};return q;
 }};
 const api=loadRoute('app/api/products/route.ts',{'next/server':{NextResponse},'@supabase/supabase-js':{createClient:()=>client},'@/lib/mfa':{requireVerifiedMfa:async()=>{}},'@/lib/site-origin':{siteOrigin:()=> 'https://www.unomesa.com'},'@/lib/permissions':{permissionsFor:(role,status)=>({canManageQuoteProducts:role==='administrador'&&status==='activo'})},'@/lib/server-scale':{readBoundedJson:r=>r.json(),takeDistributedRateLimit:async()=>{},RequestSafetyError:class extends Error{}}});
 for(const restaurant of [A,B]){const response=await api.POST(request('/api/products',{restaurant_id:restaurant,id:'product-b',name:'Tampered',price:1}));assert.equal(response.status,400);assert.equal(rows[1].name,'Menu B private');}
 assert.deepEqual(mutations,[]);assert.equal((await api.POST(request('/api/products',{restaurant_id:A,id:'product-a',name:'Updated A',price:70}))).status,200);assert.deepEqual(mutations,['product-a']);assert.equal(rows[1].price,80);
 for(account of [{id:A,can_write:false},{id:B,can_write:true},null]){
  assert.equal((await api.POST(request('/api/products',{restaurant_id:A,id:'product-a',name:'Denied',price:1}))).status,400);
 }
 assert.deepEqual(mutations,['product-a']);assert.equal(rows[0].price,70);
 commercial=true;
 assert.equal((await api.POST(request('/api/products',{restaurant_id:A,id:'product-a',name:'Paid delegated support',price:70}))).status,200);
});

test('billing context binds the requested restaurant to the verified actor and verifies the root for branches',async()=>{
 const memberRows=[{restaurant_id:A,user_id:actor,role:'administrador',status:'activo'},{restaurant_id:'child-a',user_id:actor,role:'lectura',status:'activo'}];
 const restaurants=[{id:A,owner_id:actor},{id:B,owner_id:foreign},{id:'child-a',owner_id:actor,billing_parent_id:A},{id:'child-b',owner_id:foreign,billing_parent_id:B}];
 const client={auth:{getUser:async()=>({data:{user:{id:actor,email_confirmed_at:'2026-11-28'}},error:null})},from:table=>{const filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},async maybeSingle(){return{data:(table==='v2_members'?memberRows:restaurants).find(r=>filters.every(([k,v])=>r[k]===v))||null,error:null}}};return q;}};
 const {billingContext}=loadRoute('lib/billing-server.ts',{'@supabase/supabase-js':{createClient:()=>client},'@/lib/mfa':{requireVerifiedMfa:async()=>{}},'./server-scale':{RequestSafetyError:class extends Error{},readBoundedJson:r=>r.json()},'./site-origin':{siteOrigin:()=> 'https://www.unomesa.com'}});
 const req=request('/api/billing/checkout',{});
 await assert.rejects(billingContext(req,B),/Solo el administrador/);
 const accepted=await billingContext(req,A);assert.equal(accepted.restaurant.id,A);assert.equal(accepted.user.id,actor);
 // Branch IDs are UUIDs in production. Use valid IDs to exercise root traversal.
 const branchA='00000000-0000-4000-8000-000000000021',branchB='00000000-0000-4000-8000-000000000022';
 restaurants[2].id=branchA;restaurants[3].id=branchB;memberRows[1].restaurant_id=branchA;
 assert.equal((await billingContext(req,branchA)).restaurant.id,A);
 await assert.rejects(billingContext(req,branchB),/Acceso no autorizado/);
 memberRows.push({restaurant_id:branchB,user_id:actor,role:'administrador',status:'activo'});
 await assert.rejects(billingContext(req,branchB),/Solo el administrador/);
});
