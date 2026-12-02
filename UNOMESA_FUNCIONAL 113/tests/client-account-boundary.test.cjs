const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');

// Exercise the actual account reader against deterministic transports. These
// are client regressions, not a substitute for PostgreSQL RLS integration tests.
function fixture({verifiedUser='user-a',remembered='restaurant-a',status='activo',billingId}={}){
 const calls=[],memberships=[
  {user_id:'user-a',restaurant_id:'restaurant-a',role:'lectura',status},
  {user_id:'user-b',restaurant_id:'restaurant-b',role:'administrador',status:'activo'}
 ];
 const client={
  auth:{getUser:async()=>({data:{user:{id:verifiedUser,user_metadata:{role:'administrador',restaurant_id:'restaurant-b'}}},error:null})},
  from(table){
   assert.equal(table,'v2_members');calls.push({table});const filters=[];
   const rows=()=>memberships.filter(row=>filters.every(([key,value])=>row[key]===value));
   const q={select:()=>q,eq:(key,value)=>{filters.push([key,value]);return q},order:()=>q,
    limit:async n=>({data:rows().slice(0,n),error:null,status:200}),
    maybeSingle:async()=>({data:rows()[0]||null,error:null,status:200})};return q;
  },
  async rpc(name,args){
   calls.push({name,args});assert.equal(name,'v2_application_access','a foreign hint must never provision an account');
   return {data:{id:billingId||args.p_restaurant,name:'Verified business',can_write:true},error:null,status:200};
  }
 };
 const reader=load('lib/account-access.ts',{
  './initial-read':load('lib/initial-read.ts',{}, {AbortController,DOMException,setTimeout,clearTimeout}),
  './branches':{rememberedBranch:()=>remembered},
  './export-limits':{exportBudget:()=>{throw Error('Unexpected catalog read')}},
  '@/lib/permissions':load('lib/permissions.ts')
 });
 return {client,calls,read:()=>reader.readVerifiedAccount(client,'user-a')};
}

test('a different authenticated user cannot satisfy a stale account read',async()=>{
 const f=fixture({verifiedUser:'user-b'});
 await assert.rejects(f.read(),error=>error.kind==='invalid_session');
 assert.deepEqual(f.calls,[]);
});

test('a foreign remembered branch is a preference only and cannot change the verified tenant',async()=>{
 const f=fixture({remembered:'restaurant-b'}),account=await f.read();
 assert.equal(account.restaurantId,'restaurant-a');
 const billing=f.calls.filter(call=>call.name==='v2_application_access');
 assert.equal(billing.length,1);assert.equal(billing[0].args.p_restaurant,'restaurant-a');
});

test('a successful billing transport returning another tenant is rejected before presentation',async()=>{
 const f=fixture({billingId:'restaurant-b'});
 await assert.rejects(f.read(),error=>error.kind==='failed');
});

test('editable user metadata cannot restore an inactive database membership',async()=>{
 const f=fixture({status:'inactivo'});
 await assert.rejects(f.read(),error=>error.kind==='revoked');
 assert.equal(f.calls.some(call=>call.name),false);
});

test('the pre-migration fallback reads only the existing commercial contract, and never substitutes for a denied RPC',async()=>{
 const f=fixture(),names=[];
 f.client.rpc=async (name,args)=>{
   names.push(name);
   if(name==='v2_application_access')return {data:null,error:{code:'PGRST202'},status:404};
   assert.equal(name,'v2_account_billing');return {data:{id:args.p_restaurant,can_write:true},error:null};
 };
 const original=await f.read();assert.deepEqual(names,['v2_application_access','v2_account_billing']);assert.equal(original.sandboxAccessUntil,null);
 names.length=0;f.client.rpc=async name=>{names.push(name);return {data:null,error:{code:'42501'},status:403}};
 await assert.rejects(f.read(),error=>error.kind==='failed');assert.deepEqual(names,['v2_application_access']);
});
