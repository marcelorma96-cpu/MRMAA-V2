const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,mocks={}){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:m,exports:m.exports,require:n=>{if(n in mocks)return mocks[n];if(n==='./initial-read')return load('lib/initial-read.ts');throw Error(n)},console,URL});return m.exports;}
const {registrationHistory}=load('lib/registration-guard.ts');
function db(tables={},error=false){return {from(table){let filters=[];const q={select(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},ilike(k,v){filters.push(r=>String(r[k]).toLowerCase()===v.replace(/\\([\\%_])/g,'$1'));return q},limit(){return Promise.resolve({data:(tables[table]||[]).filter(r=>filters.every(f=>f(r))),error:error?{message:'unavailable'}:null})}};return q}}}
test('existing, inactive, cross-provider and historical accounts never qualify for another trial',async()=>{
 assert.equal(await registrationHistory(db(),'new@example.test','new'),'new');
 assert.equal(await registrationHistory(db({v2_members:[{user_id:'u',status:'activo'}]}),'x@example.test','u'),'ready');
 assert.equal(await registrationHistory(db({v2_members:[{user_id:'u',status:'inactivo'}]}),'x@example.test','u'),'blocked');
 assert.equal(await registrationHistory(db({v2_members:[{user_id:'other',email:'Owner@Example.Test'}]}),' OWNER@example.test ','new'),'blocked');
 assert.equal(await registrationHistory(db({v2_restaurants:[{id:'r',owner_id:'u'}]}),'x@example.test','u'),'blocked');
 assert.equal(await registrationHistory(db({v2_legal_acceptances:[{user_id:'u'}]}),'x@example.test','u'),'blocked');
 assert.equal(await registrationHistory(db({v2_members:[{email:'a_b@example.test'}]}),'a_b@example.test'),'blocked');
 await assert.rejects(registrationHistory(db({},true),'x@example.test','u'));
});
test('password signup stops before intent or Auth for existing email, rejects duplicate Auth responses',async()=>{
 let history='blocked',calls=[],identities=[{provider:'email'}];
 class BillingError extends Error{constructor(message,status=400,code='ERROR'){super(message);this.status=status;this.code=code}}
 const admin={rpc:async()=>{calls.push('intent');return {data:{state:'signup',attempt_id:'attempt',registration_token:'token'}}}};
 const client={auth:{signUp:async()=>{calls.push('signup');return {data:{user:{identities},session:null}}}}};
 const api=load('app/api/register/route.ts',{
  'node:crypto':{randomUUID:()=> 'test-reference'},
  '@/lib/registration-error':load('lib/registration-error.ts'),
  'next/server':{NextResponse:{json:(body,o)=>({body,status:o?.status||200})}},
  '@/lib/registration-guard':{registrationHistory:async()=>history},
  '@/lib/billing-server':{BillingError,requestBody:async()=>({email:'existing@example.test',password:'Strong123!',accepted:true,language:'es',currency:'GTQ',full_name:'Owner',restaurant_name:'Restaurant',plan_code:'advanced',billing_cycle:'month'}),strictRateLimit:async()=>{},serverClients:()=>({admin,client})},
  '@/lib/plans':{isPlan:()=>true,isBillingInterval:()=>true,PUBLIC_SIGNUP_ENABLED:true},
  '@/lib/site-origin':{siteOrigin:()=>''}
 });
 const req={url:'https://unomesa.test/api/register'};
 const first=await api.POST(req);assert.equal(first.status,409);assert.equal(first.body.code,'ACCOUNT_EXISTS');assert.equal(calls.length,0);
 history='new';identities=[];assert.equal((await api.POST(req)).body.code,'ACCOUNT_EXISTS');
 identities=[{provider:'email'}];assert.equal((await api.POST(req)).body.ok,true);
});

test('returning accounts read original billing without running provisioning functions',async()=>{
 const {readVerifiedAccount}=load('lib/account-access.ts',{'./branches':{rememberedBranch:()=>undefined},'./export-limits':{exportBudget:()=>({})},'@/lib/permissions':{permissionsFor:(_r,s)=>({canRead:s==='activo'})}});
 for(const status of ['trialing','active','expired'])for(const exempt of [false,true]){
  const billing={id:'r',name:'Existing',plan_code:'basic',trial_ends_at:'2026-01-01',subscription_status:status,can_write:status!=='expired',trial_exempt:exempt};
  const before=JSON.stringify(billing),calls=[];
  const client={auth:{getUser:async()=>({data:{user:{id:'u'}}})},from(){const q={select(){return q},eq(){return q},order(){return q},limit:async()=>({data:[{restaurant_id:'r',status:'activo'}]}),maybeSingle:async()=>({data:{role:'admin',status:'activo'}})};return q},rpc:async(name)=>{calls.push(name);assert.equal(name,'v2_application_access');return {data:billing}}};
  const result=await readVerifiedAccount(client,'u');assert.equal(result.trialEndsAt,billing.trial_ends_at);assert.equal(result.planCode,'basic');assert.equal(result.trialExempt,exempt);assert.equal(JSON.stringify(billing),before);assert.equal(calls.length,1);
 }
});
test('selected 85th location is authorized explicitly; inaccessible selection cannot provision a new account',async()=>{
 const {readVerifiedAccount}=load('lib/account-access.ts',{'./branches':{rememberedBranch:()=>undefined},'./export-limits':{exportBudget:()=>({})},'@/lib/permissions':{permissionsFor:(_r,s)=>({canRead:s==='activo'})}});
 const memberships=Array.from({length:85},(_,i)=>({user_id:'u',restaurant_id:'b'+i,status:'activo',role:'gerente'})),calls=[];
 const client={auth:{getUser:async()=>({data:{user:{id:'u'}}})},from(table){assert.equal(table,'v2_members');const filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push(x=>x[k]===v);return q},order:()=>q,limit:async n=>({data:memberships.filter(x=>filters.every(f=>f(x))).slice(0,n)}),maybeSingle:async()=>({data:memberships.find(x=>filters.every(f=>f(x)))||null})};return q},rpc:async(name,args)=>{calls.push(name);assert.equal(name,'v2_application_access');return {data:{id:args.p_restaurant,name:'Selected',can_write:true,branch_enabled:true,branch_capacity:85,billing_root_id:'b0'}}}};
 assert.equal((await readVerifiedAccount(client,'u','b84')).restaurantId,'b84');assert.equal(calls.length,1);
 await assert.rejects(readVerifiedAccount(client,'u','unrelated'),/No tiene acceso/);assert.equal(calls.length,1);
});

test('account loading distinguishes a transport outage from an actionable permission or schema failure',async()=>{
 const {readVerifiedAccount}=load('lib/account-access.ts',{'./branches':{rememberedBranch:()=>undefined},'./export-limits':{exportBudget:()=>({})},'@/lib/permissions':{permissionsFor:(_r,s)=>({canRead:s==='activo'})}});
 for(const [error,status,kind] of [[{message:'Service unavailable'},503,'retry'],[{code:'42501',message:'permission denied'},403,'failed'],[{code:'PGRST202',message:'function missing'},404,'failed'],[{message:'Failed to fetch'},0,'retry']]){
  const client={auth:{getUser:async()=>({data:{user:{id:'u'}}})},from(){const q={select:()=>q,eq:()=>q,order:()=>q,limit:async()=>({data:null,error,status})};return q}};
  await assert.rejects(readVerifiedAccount(client,'u'),failure=>failure.kind===kind);
 }
});
