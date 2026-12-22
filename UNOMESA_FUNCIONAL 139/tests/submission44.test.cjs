const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
test('Store purchase conflicts name the recovery action and keep user data private',()=>{
 const {storeErrorMessage}=require('./helpers/load-ts.cjs')('lib/store-billing-message.ts');
 for(const code of ['STORE_APPLE_GROUP_CONFLICT_TEST','STORE_APPLE_GROUP_CONFLICT_LIVE'])for(const en of [false,true]){
 const s=storeErrorMessage({code,message:'internal-xyz'},en);
 a.match(s,en?/Help with a purchase → Restore purchases/:/Ayuda con una compra → Restaurar compras/);
 a.doesNotMatch(s,/internal-xyz/);
 }
});
function deletion({alive=true,mfa=true,accepted=true,verified=true}={}){
 const sent=[];
 const client={auth:{getUser:async()=>({data:{user:{id:'verified-id',email:'member@example.test',email_confirmed_at:verified?'now':null}}})},rpc:async name=>{a.equal(name,'v2_session_alive');return{data:alive}}};
 const {POST}=require('./helpers/load-ts.cjs')('app/api/account/deletion-request/route.ts',{
 'next/server':{NextResponse:{json:(body,opts)=>({...body,status:opts.status})}},
 '@/lib/billing-server':{requestBody:async req=>req.body,serverClients:()=>({client}),strictRateLimit:async()=>{},BillingError:class extends Error{}},
 '@/lib/mail-brand':{mailSender:()=> 'support@unomesa.com'},
 '@/lib/mfa':{requireVerifiedMfa:async()=>{if(!mfa)throw Error()}},
 'nodemailer':{default:{createTransport:()=>({sendMail:async args=>{sent.push(args);return {accepted:accepted?['support@unomesa.com']:[]}}})}}
 },{process:{env:{MRMAA_SMTP_HOST:'example.test',MRMAA_SMTP_USER:'test',MRMAA_SMTP_PASSWORD:'mock'}}});
 return {sent,run:(intent='request_personal_deletion',token='Bearer only-for-test')=>POST({headers:{get:()=>token},body:{intent,language:'en',user:'forged',email:'malicious@example.test'}})};
}
test('submission requires an authenticated, verified live session, MFA, explicit intent and successful acceptance',async()=>{
 for(const options of [{alive:false},{verified:false},{mfa:false},{}]){
  const f=deletion(options);a.equal((await f.run(undefined,'')).status,401);a.equal((await f.run('delete_now')).status,400);
  if(Object.keys(options).length)a.ok([401,403].includes((await f.run()).status));
  a.equal(f.sent.length,0);
 }
 a.equal((await deletion({accepted:false}).run()).status,503);
 const f=deletion(),r=await f.run();a.equal(r.status,202);a.ok(r.reference);
 a.equal(f.sent[0].to,'support@unomesa.com');a.match(f.sent[0].text,/verified-id/);a.doesNotMatch(f.sent[0].text,/malicious|forged|only-for-test/);
});
