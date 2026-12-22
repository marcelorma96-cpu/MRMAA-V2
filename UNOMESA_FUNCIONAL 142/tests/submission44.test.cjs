const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
test('Store purchase conflicts name the recovery action and keep user data private',()=>{
 const {storeErrorMessage}=require('./helpers/load-ts.cjs')('lib/store-billing-message.ts');
 for(const code of ['STORE_APPLE_GROUP_CONFLICT_TEST','STORE_APPLE_GROUP_CONFLICT_LIVE'])for(const en of [false,true]){
 const s=storeErrorMessage({code,message:'internal-xyz'},en);
 a.match(s,en?/Help with a purchase → Restore purchases/:/Ayuda con una compra → Restaurar compras/);
 a.doesNotMatch(s,/internal-xyz/);
 }
});
// Acknowledgement now means the database confirmed receipt. SMTP runs in a
// separate worker. See account-deletion117.test.cjs for delivery and retries.
const ref='cfeebfa6-f27f-43d6-9b93-8174222afc10';
function deletion({alive=true,mfa=true,recorded=true,verified=true,agent=false}={}){
 const writes=[],reads=[];
 const client={auth:{getUser:async()=>({data:{user:{id:'verified-id',email:'member@example.test',email_confirmed_at:verified?'now':null}}})},
   rpc:async name=>({data:name==='v2_session_alive'?alive:name==='v2_is_support_agent'?agent:false})};
 const admin={rpc:async(name,args)=>{writes.push({name,...args});return recorded?{data:ref}:{error:{message:'private'}}},
  from(name){reads.push(name);return {select(){return this},is(){return this},not(){return this},order(){return this},limit(){return {data:[{id:ref}]}}}}};
 const {POST,GET}=require('./helpers/load-ts.cjs')('app/api/account/deletion-request/route.ts',{
 'next/server':{NextResponse:{json:(body,opts)=>({...body,status:opts.status})}},
 '@/lib/billing-server':{requestBody:async req=>req.body,serverClients:()=>({client,admin}),strictRateLimit:async()=>{},
   BillingError:class extends Error{constructor(msg,status){super(msg);this.status=status}}},
 '@/lib/mfa':{requireVerifiedMfa:async()=>{if(!mfa)throw Error()}}
 },{console:{error(){}}});
 return {writes,reads,run:(intent='request_personal_deletion',token='Bearer only-for-test')=>POST({headers:{get:()=>token},body:{intent,language:'en',user:'forged',email:'malicious@example.test'}}),
   list:(query='')=>GET({headers:{get:()=> 'Bearer only-for-test'},nextUrl:new URL('https://example.invalid/'+query)})};
}
test('deletion requires a verified live user, MFA, explicit intent and durable receipt, not browser identity',async()=>{
 for(const options of [{alive:false},{verified:false},{mfa:false},{}]){
  const f=deletion(options);a.equal((await f.run(undefined,'')).status,401);a.equal((await f.run('delete_now')).status,400);
  if(Object.keys(options).length)a.ok([401,403].includes((await f.run()).status));
  a.equal(f.writes.length,0);
 }
 const fail=await deletion({recorded:false}).run();a.equal(fail.status,503);a.equal(fail.ok,false);a.equal(fail.reference,undefined);
 const f=deletion(),r=await f.run();a.equal(r.status,202);a.equal(r.reference,ref);
 a.deepEqual(f.writes,[{name:'v2_record_deletion_request',p_user_id:'verified-id',p_language:'en'}]);
 a.doesNotMatch(JSON.stringify(r),/malicious|forged|only-for-test|verified-id/);
});
test('only a verified support session can read outstanding personal requests, without any restaurant grants',async()=>{
 for(const options of [{agent:true,alive:false},{agent:true,verified:false},{agent:true,mfa:false},{agent:false}]){
  const f=deletion(options);a.ok([401,403].includes((await f.list()).status));a.deepEqual(f.reads,[]);
 }
 const f=deletion({agent:true});a.equal((await f.list('?after=invalid')).status,400);a.deepEqual(f.reads,[]);
 const r=await f.list();a.equal(r.status,200);a.equal(r.items[0].id,ref);a.deepEqual(f.reads,['v2_account_deletion_requests']);a.deepEqual(f.writes,[]);
});
