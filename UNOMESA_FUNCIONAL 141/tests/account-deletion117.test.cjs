const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const load = require('./helpers/load-ts.cjs');

test('117 • RLS, server-only grants, repeat submission, mail lease, retries and closure', async () => {
  const db = new PGlite();
  const id = randomUUID();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      insert into auth.users values ('${id}');
      create table public.v2_support_grants(id uuid primary key);
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
    const folder = 'supabase/migrations/';
    const name = fs.readdirSync(folder).find(s=>s.endsWith('_unomesa_117_account_deletion_mail.sql'));
    await db.exec('begin;\n'+fs.readFileSync(folder+name,'utf8')+'\ncommit;');
    const record = () => db.query('select public.v2_record_deletion_request($1,$2) as ref',[id,'es']).then(x=>x.rows[0].ref);
    const claim = () => db.query('select * from v2_claim_deletion_mail()').then(x=>x.rows);
    const table = 'v2_account_deletion_requests';
    const one = () => db.query('select * from '+table).then(x=>x.rows[0]);
    assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.v2_account_deletion_requests'::regclass")).rows[0].relrowsecurity,true);
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      await assert.rejects(record(), /permission denied/); await assert.rejects(claim(), /permission denied/);
      await assert.rejects(one(), /permission denied/);
      await assert.rejects(db.exec("insert into "+table+"(language) values('es')"), /permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.deepEqual(await claim(),[]);
    await assert.rejects(db.query('select v2_record_deletion_request($1,$2)',[id,'xx']),/check constraint/);
    const ref = await record();
    assert.equal(await record(), ref);
    assert.equal((await claim())[0].attempts,1);
    assert.equal(await record(), ref);
    assert.deepEqual(await claim(),[]);
    assert.equal((await one()).notified_at,null);
    await db.exec("update "+table+" set next_attempt_at=now()-interval '1 minute'");
    const revived = await claim();assert.equal(revived.length,1);assert.equal(revived[0].id,ref);assert.equal(revived[0].attempts,2);
    await db.exec("update "+table+" set notified_at=now(), next_attempt_at=now()-interval '1 minute'");
    assert.deepEqual(await claim(),[]);
    assert.equal(await record(),ref);
    await db.exec("update "+table+" set closed_at=now()");
    assert.notEqual(await record(),ref);
    await db.exec("update "+table+" set closed_at=now()");
    assert.deepEqual(await claim(),[]);
    await db.exec('reset role');
    assert.equal((await db.query('select * from v2_support_grants')).rows.length,0);
    assert.equal((await db.query('select * from auth.users')).rows.length,1);
    await record();
    // Local fixture only. The request table cannot block account removal.
    await db.exec('delete from auth.users');
    assert.deepEqual(await claim(),[]);
    assert.equal((await one()).user_id,null);
  } finally { await db.close(); }
});

const ref=randomUUID(),owner=randomUUID();
function worker({reject=false,badPassword=false,badOwner=false,empty=false}={}) {
  let claims=0;const logs=[],sent=[],writes=[];
  const env={CRON_SECRET:'test-cron',MRMAA_SMTP_HOST:'smtp.gmail.com',MRMAA_SMTP_PORT:'465',MRMAA_SMTP_USER:'sender@example.test',MRMAA_SMTP_PASSWORD:'abcd efgh ijkl mnop'};
  const admin={
    async rpc(name){assert.equal(name,'v2_claim_deletion_mail');claims++;
      return {data:claims>1||empty?[]:[{id:ref,user_id:owner,language:'es',attempts:1,requested_at:new Date().toISOString()}]};},
    auth:{admin:{getUserById:async id=>({data:{user:{id:badOwner?'wrong-id':id,email:'member@example.test',email_confirmed_at:'verified'}}})}},
    from(table){
      assert.equal(table,'v2_account_deletion_requests');
      return {update(body){writes.push(Object.keys(body));return this},eq(k,v){writes.push([k,v]);return this},is(k,v){writes.push([k,v]);return this},
        select(){return this},async maybeSingle(){return {data:{id:ref}}}};
    }
  };
  const credentials=load('lib/smtp-credentials.ts',{}, {process:{env}});
  const {GET}=load('app/api/account/deletion-notices/route.ts',{
    'next/server':{NextResponse:{json:(body,opts)=>({...body,status:opts.status})}},
    '@/lib/billing-server':{serverClients:()=>({admin})},
    '@/lib/mail-brand':{mailSender:()=> 'support@unomesa.com'},
    '@/lib/smtp-credentials':credentials,
    'nodemailer':{default:{createTransport:opts=>{
      assert.equal(opts.auth.pass,'abcdefghijklmnop');assert.ok(opts.secure&&opts.requireTLS);
      return {close(){},async sendMail(args){
        sent.push(args);
        if(badPassword)throw Object.assign(new Error('private'),{responseCode:535});
        return {accepted:reject?[]:['support@unomesa.com']};
      }};
    }}}
  },{process:{env},console:{error:(...v)=>logs.push(v)}});
  return {logs,sent,writes,claims:()=>claims,run:(token='Bearer test-cron')=>GET({headers:{get:()=>token}})};
}
test('117 • mail worker rejects public calls and sends nothing if idle', async()=>{
 const f=worker({empty:true});
 for(const token of ['','test-cron','Bearer different'])assert.equal((await f.run(token)).status,401);
 assert.equal(f.claims(),0);assert.equal((await f.run()).status,200);assert.equal(f.claims(),1);
 assert.equal(f.sent.length,0);assert.equal(f.writes.length,0);
});
test('117 • SMTP 535, invalid recipient and identity mismatch keep receipt pending and logs clean',async()=>{
 for (const mode of [{badPassword:true},{reject:true},{badOwner:true}]){
    const f=worker(mode);const r=await f.run();assert.equal(r.status,503);
    assert.equal(f.writes.length,0);assert.equal(f.sent.length,mode.badOwner?0:1);
    const logs=JSON.stringify(f.logs);
    for(const s of [ref,owner,'member@','test-cron','private','mnop']) assert.ok(!logs.includes(s));
    if(mode.badPassword)assert.match(logs,/UM-DELETION-SMTP-AUTH/);
 }
});
test('117 • accepted delivery only notifies support with a stable reference and conditional update',async()=>{
 const f=worker();const r=await f.run();assert.equal(r.status,200);assert.equal(r.sent,1);assert.equal(f.sent.length,1);
 const m=f.sent[0];assert.equal(m.to,'support@unomesa.com');assert.ok(m.text.includes(owner)&&m.text.includes('member@example.test')&&m.messageId.includes(ref));
 assert.deepEqual(f.writes,[['notified_at'],['id',ref],['attempts',1],['notified_at',null],['closed_at',null]]);
});
test('117 • only Gmail grouped passwords are compacted and the cron is registered',()=>{
 const {smtpCredentials}=load('lib/smtp-credentials.ts');
 const env={MRMAA_SMTP_USER:'sender',MRMAA_SMTP_HOST:'smtp.other.test',MRMAA_SMTP_PASSWORD:'abcd efgh ijkl mnop'};
 assert.equal(smtpCredentials(env).pass,env.MRMAA_SMTP_PASSWORD);
 assert.equal(smtpCredentials({...env,MRMAA_SMTP_HOST:'smtp.gmail.com'}).pass,'abcdefghijklmnop');
 assert.throws(()=>smtpCredentials({...env,MRMAA_SMTP_PORT:'25'}));
 assert.ok(JSON.parse(fs.readFileSync('vercel.json','utf8')).crons.some(c=>c.path==='/api/account/deletion-notices'&&c.schedule==='*/5 * * * *'));
});

test('117 • support login retains the password and email challenge without leaking a code on SMTP failure',async()=>{
  const env={MRMAA_SMTP_USER:'support@unomesa.com', MRMAA_SMTP_PASSWORD:'abcd efgh ijkl mnop',
    MRMAA_SMTP_HOST:'smtp.gmail.com', SUPABASE_SECRET_KEY:'local-test-only'};
  const who={id:randomUUID(),email:env.MRMAA_SMTP_USER,email_confirmed_at:'today'};
  const session=randomUUID();
  const capture=[],logs=[],db=[];
  let reject=true;
  const smtpCredentials=load('lib/smtp-credentials.ts',{}, {process:{env}});
  const mail=load('lib/mail-brand.ts',{'./site-origin':{siteOrigin:()=>''}},{process:{env}});
  const mod=load('app/api/security/email/route.ts',{
    'next/server':{NextResponse:{json:(body,opts)=>({...body,status:opts.status})}},
    '@/lib/billing-server':{requestBody:async req=>req.body,serverClients:()=>({
      client:{auth:{getUser:async()=>({data:{user:who}})},rpc:async()=>({data:true})},
      admin:{rpc:async (key,args)=>{db.push([key,args]);return {data:key==='v2_take_rate_limit'?true:'sent'}}}
    })},
    '@/lib/google-auth':{enabledSocialProvider:()=>false,hasOAuthMethod:()=>false},
    '@/lib/mail-brand':mail,'@/lib/smtp-credentials':smtpCredentials,'@/lib/site-origin':{siteOrigin:()=>''},
    nodemailer:{default:{createTransport:config=>({close(){},async sendMail(message){
      capture.push({config,message});if(reject)throw {code:'EAUTH',responseCode:535,message:'private reply'};return {accepted:[who.email]};
    }})}}
  },{process:{env},console:{error:(...v)=>logs.push(v)}});
  const login=method=>mod.POST({headers:{get:()=> 'Bearer x.'+Buffer.from(JSON.stringify({sub:who.id,session_id:session,amr:[{method}]})).toString('base64url')+'.fixture'},
    body:{action:'send',purpose:'login',email:'forged@example.test',language:'es'}});
  assert.equal((await login('recovery')).status,403);assert.equal(capture.length,0);
  const denied=await login('password');
  assert.equal(denied.status,503);assert.equal(denied.error,'EMAIL_DELIVERY_FAILED');assert.ok(!denied.verified);
  assert.match(JSON.stringify(logs),/EAUTH.*535/);assert.doesNotMatch(JSON.stringify(logs),/private reply|@|mnop|\d{6}/);
  reject=false;
  const ok=await login('password');assert.equal(ok.status,200);assert.equal(ok.sent,true);assert.ok(!ok.verified);
  assert.equal(capture.length,2);
  for(const {config,message} of capture){
    assert.equal(message.to,who.email);assert.equal(message.from,'UnoMesa <passcode@unomesa.com>');
    assert.equal(config.auth.user,who.email);assert.equal(config.auth.pass,'abcdefghijklmnop');
    assert.match(message.text,/\b\d{6}\b/);
  }
  assert.ok(db.filter(([n])=>n==='v2_email_challenge').every(([,p])=>p.p_issue===true&&p.p_email===who.email));
});
