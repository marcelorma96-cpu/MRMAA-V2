const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const project = path.resolve(__dirname,'..');
process.chdir(project);
const entry = path.join(project,'tests/apple-live-checkout-integration.test.cjs');
// Reuse the PostgreSQL/StoreKit fixture. Its independent tests register in their own test file.
const helpers = fs.readFileSync(entry,'utf8');
const template = new Module(entry,module);
template.filename=entry;
template.paths=Module._nodeModulePaths(path.dirname(entry));
const standardRequire = template.require.bind(template);
template.require = id => id==='node:test' ? (()=>{}) : standardRequire(id);
template._compile(helpers + "module.exports={install,addOwner,fixture,ok,PGlite,sandbox,randomUUID,basic,advanced};",entry);
const {install,addOwner,fixture,ok,PGlite,sandbox,randomUUID,basic,advanced}=template.exports;
const test = require('node:test');
const assert = require('node:assert/strict');
const first = async (db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const candidate=fs.readFileSync(path.join(project,'83_ACCESO_TESTFLIGHT_POR_SESION.sql'),'utf8');

test('SQL 83 grants only the verified owner, selected restaurant and authenticated session; commercial status, live provider and pilot remain authoritative',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await install(db);await require('./helpers/apple-session-branch-schema.cjs').installBranchSchema(db);
 for(const file of fs.readdirSync('.').filter(f=>/^(77|78|79|80|81|82)_.*\.sql$/.test(f)).sort())await db.exec(fs.readFileSync(file,'utf8'));
 await db.exec(`CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT current_setting('test.role',true)$$;
   CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('session_id',nullif(current_setting('test.sid',true),''))$$;`);
 const app=fixture(db), owner=await addOwner(db), other=await addOwner(db);
 const a=owner.restaurant, u=owner.user, sid=(await first(db,'SELECT id FROM auth.sessions WHERE user_id=$1',[u])).id;
 const freshSid=randomUUID(); await db.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)',[freshSid,u]);
 const as=async(session=sid,user=u,role='authenticated')=>db.query("select set_config('test.uid',$1,false),set_config('test.sid',$2,false),set_config('test.role',$3,false)",[user,session,role]);
 await as();
 const sheet=ok(await app.checkout(owner,'prepare'));
 const tx=app.store.issue(sandbox,'900104',sheet.accountToken,basic);
 const result=ok(await app.checkout(owner,'verify',{reference:'900104',attempt:sheet.attempt}));
 assert.equal(result.mode,'test');
 await db.query("update v2_restaurants set trial_ends_at=now()-interval '2 days', subscription_status='cancelled', access_status='expired' where id=$1",[a]);
 const branchDefinitions = JSON.parse(fs.readFileSync('tests/fixtures/branch-installed-access.json','utf8'));
 await db.exec("create table if not exists public.v2_support_grants(restaurant_id uuid,agent_id uuid,revoked_at timestamptz,expires_at timestamptz); create or replace function public.v2_support_role(uuid) returns text language sql as 'select null::text';");
 await db.exec(branchDefinitions.v2_guard_paid_write);await db.exec(branchDefinitions.v2_accessible_restaurants);

 const before=await first(db,'select to_jsonb(r) as data from v2_restaurants r where r.id=$1',[a]);
 const api=async(r=a)=> (await first(db,'select v2_application_access($1) as a',[r])).a;
 const controls=async(r=a)=> first(db,'select v2_billing_can_write($1) as paid, v2_operational_can_write($1) as op,v2_operational_has_schedules($1) as schedules,v2_operational_user_limit($1) as cap',[r]);
 const activate=async(id=sid,product=basic,r=a,who=u,until=tx.until)=>first(db,'select v2_apple_activate_session($1,$2,$3,$4,$5,$6) as ends',[r,who,id,'900104',product,new Date(until)]);
 const sourceBefore=await first(db,'select v2_account_billing($1) as a, v2_billing_source($1) as s',[a]);
 await db.exec(candidate);await db.exec(candidate);
 assert.deepEqual((await api()).can_write,false);
 assert.equal((await controls()).op,false);
 await db.exec(`create table public.qa_clients(id uuid default gen_random_uuid(),restaurant_id uuid not null,name text not null);
     create trigger billing_guard before insert or update or delete on public.qa_clients for each row execute function public.v2_guard_paid_write();
     create table public.qa_schedules(restaurant_id uuid not null,label text not null);
     alter table public.qa_clients enable row level security;alter table public.qa_schedules enable row level security;
     grant select,insert on public.qa_clients,public.qa_schedules to authenticated;
     create policy authorized on public.qa_clients to authenticated using (restaurant_id in(select public.v2_accessible_restaurants(array['administrador'],false))) with check(restaurant_id in(select public.v2_accessible_restaurants(array['administrador'],false)));
     create policy authorized on public.qa_schedules to authenticated using(restaurant_id in(select public.v2_accessible_restaurants(array['administrador'],true)));`);
 await as(sid,u,'service_role');await activate();
 await as();
 let context=await api();
 assert.equal(context.sandbox_session,true);assert.equal(context.can_write,true);assert.equal(context.plan_code,'basic');
 assert.equal(context.subscription_status,'active');assert.ok(Date.parse(context.sandbox_refresh_before)<=Date.now()+181000);
 assert.deepEqual(await controls(),{paid:false,op:true,schedules:false,cap:1});
 assert.deepEqual(await first(db,'select v2_account_billing($1) as a,v2_billing_source($1) as s',[a]),sourceBefore);
 assert.deepEqual(await first(db,'select to_jsonb(r) as data from v2_restaurants r where r.id=$1',[a]),before);
 await db.exec('set role authenticated');
 try {
   await db.query('insert into public.qa_clients(restaurant_id,name) values($1,$2)',[a,'Synthetic client']);
   assert.equal((await first(db,'select count(*)::int as n from public.qa_clients')).n,1);
   await assert.rejects(db.query('insert into public.qa_clients(restaurant_id,name) values($1,$2)',[other.restaurant,'foreign']),/row-level security|prueba|suscrip/i);
 } finally {await db.exec('reset role');}
 await as(freshSid); assert.equal((await api()).can_write,false);
 await db.exec('set role authenticated');
 try {await assert.rejects(db.query('insert into public.qa_clients(restaurant_id,name) values($1,$2)',[a,'other session']),/row-level security|prueba|suscrip/i);}
 finally {await db.exec('reset role');}
 await as(sid,other.user); assert.ok(!(await api())?.sandbox_session);
 await as();assert.ok(!(await api(other.restaurant))?.sandbox_session);
 await db.exec("set role authenticated");
 try { await assert.rejects(activate(),/permission denied/i); }
 finally {await db.exec('reset role');}
 await assert.rejects(activate(freshSid,advanced),/STORE_SESSION_INELIGIBLE/);
 await assert.rejects(activate(freshSid,basic,other.restaurant,other.user),/STORE_SESSION_INELIGIBLE/);
 await db.query("update v2_apple_sandbox_accounts set cancel_at_period_end=true where restaurant_id=$1",[a]);
 assert.equal((await api()).can_write,true);
 await db.query("update v2_store_purchases set is_ended=true where restaurant_id=$1",[a]);
 assert.equal((await api()).can_write,false);
 await db.query("update v2_store_purchases set is_ended=false where restaurant_id=$1",[a]);
 await db.exec("create or replace function public.v2_mfa_session_allowed() returns boolean language sql as 'select false'");
 assert.ok(!(await api())?.sandbox_session);
 await db.exec("create or replace function public.v2_mfa_session_allowed() returns boolean language sql as 'select true'");
 await db.query("update v2_members set status='inactivo' where restaurant_id=$1 and user_id=$2",[a,u]);
 assert.ok(!(await api())?.sandbox_session);
 await db.query("update v2_members set status='activo' where restaurant_id=$1 and user_id=$2",[a,u]);
 await db.query("update v2_restaurants set access_status='suspended' where id=$1",[a]); assert.ok(!(await api()).sandbox_session);
 await db.query("update v2_restaurants set access_status='expired' where id=$1",[a]);
 await db.query("insert into v2_device_sessions(session_id,revoked_at) values($1,now())",[sid]);
 assert.ok(!(await api()).sandbox_session);
 await db.query("delete from v2_device_sessions where session_id=$1",[sid]);
 await db.query("select v2_apple_end_session_access($1,'900104')",[a]); assert.ok(!(await api()).sandbox_session);
 await db.query("update v2_restaurants set billing_enforcement_enabled=false where id=$1",[a]); assert.equal((await activate()).ends,null);
 await db.query("update v2_restaurants set billing_enforcement_enabled=true where id=$1",[a]);
 await activate();await db.query("update v2_apple_sandbox_session_access set refresh_before=now()-interval '1 second' where restaurant_id=$1",[a]);
 assert.ok(!(await api()).sandbox_session);

 await db.query("update v2_restaurants set lemon_subscription_id='LS1',lemon_customer_id='C1',billing_current_period_end=now()-interval '2 days',subscription_status='cancelled' where id=$1",[a]);
 await db.query(`insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id,external_customer_id,plan_code,billing_cycle)
   values($1,$2,'lemon_squeezy','live','LS1','C1','basic','month') on conflict(restaurant_id) do update set provider='lemon_squeezy',mode='live',
   external_subscription_id='LS1',external_customer_id='C1',plan_code='basic',billing_cycle='month'`,[a,u]);
 await assert.rejects(activate(),/STORE_SESSION_INELIGIBLE/);
 await db.query("insert into v2_lemon_terminal_sources(restaurant_id,mode,external_subscription_id,terminal) values($1,'live','LS1',true)",[a]);
 await db.query("update v2_apple_sandbox_accounts set verified_until=now()-interval '1 day',is_active=false,is_ended=true,checked_at=now()-interval '1 hour' where restaurant_id=$1",[a]);
 await db.query("update v2_store_purchases set is_ended=true,verified_until=now()-interval '1 day',checked_at=now()-interval '1 hour' where restaurant_id=$1",[a]);
 const commercialSnapshot=async()=>first(db,'select to_jsonb(r) as restaurant,to_jsonb(p) as payment from v2_restaurants r join v2_payment_accounts p on p.restaurant_id=r.id where r.id=$1',[a]);
 const releasedLemon=await commercialSnapshot();
 // Apply the verified effective SKU at each step, including a shorter but still
 // valid Sandbox period on a plan change. The expired commercial tier is separate.
 for(const [product,plan,minutes,limit] of [[basic,'basic',8,1],['com.unomesa.intermediate.month','intermediate',5,5],[basic,'basic',4,1]]){
   const until=Date.now()+minutes*60000;
   await as(sid,u,'service_role');await activate(sid,product,a,u,until);await as();
   const current=await api();
   assert.equal(current.can_write,true);
   assert.equal(current.plan_code,plan);
   assert.equal(Date.parse(current.billing_current_period_end),until);
   assert.deepEqual(await controls(),{paid:false,op:true,schedules:plan!=='basic',cap:limit});
   await as(freshSid);assert.equal((await api()).can_write,false);await as();
 }
 assert.deepEqual(await commercialSnapshot(),releasedLemon);
 await as(sid,u,'service_role');await activate(sid,advanced);await as();
 assert.deepEqual(await controls(),{paid:false,op:true,schedules:true,cap:15});
 assert.equal((await api()).plan_code,'advanced');
 await db.exec('alter table v2_branches add column if not exists updated_at timestamptz default now(); create table v2_clients(id uuid primary key default gen_random_uuid(),restaurant_id uuid references v2_restaurants,name text,deleted_at timestamptz,created_at timestamptz,updated_at timestamptz);');
 await db.query("insert into v2_clients(restaurant_id,name) values($1,'Owner customer'),($2,'Other company customer')",[a,other.restaurant]);
 const request=randomUUID();
 const create=async(req,source=null,opts={},session=sid)=>first(db,'select v2_apple_create_branch($1,$2,$3,$4,$5,$6,$7) as id',[a,u,session,req,'Test branch',source,opts]);
 // Service authorization rechecks the same session/owner, it does not impersonate a JWT.
 await as(null,null,'service_role');
 await assert.rejects(create(randomUUID(),other.restaurant,{clients:true}),/BRANCH_SOURCE/);
 await assert.rejects(create(randomUUID(),a,{clients:true},freshSid),/BRANCH_ACCESS/);
 const {id:branch}=await create(request,a,{clients:true});
 assert.equal((await create(request,a,{clients:true})).id,branch);
 await assert.rejects(create(randomUUID()),/BRANCH_CAPACITY/);
 assert.equal((await first(db,'select v2_apple_branch_worker_allowed($1) as ok',[request])).ok,true);
 await db.query("insert into v2_device_sessions(session_id,revoked_at) values($1,now())",[sid]);
 assert.equal((await first(db,'select v2_apple_branch_worker_allowed($1) as ok',[request])).ok,false);
 assert.equal((await first(db,'select v2_branch_copy_step($1) as body',[request])).body.status,'payment_required');
 assert.equal((await first(db,'select count(*)::integer as n from v2_clients where restaurant_id=$1',[branch])).n,0);
 await db.query('delete from v2_device_sessions where session_id=$1',[sid]);
 for(let n=0;n<8;n++)await db.query('select v2_branch_copy_step($1)',[request]);
 assert.deepEqual((await db.query('select name from v2_clients where restaurant_id=$1',[branch])).rows,[{name:'Owner customer'}]);
 assert.equal((await first(db,'select status from v2_branch_jobs where id=$1',[request])).status,'done');
 await as();
 const listed=(await first(db,"select v2_branch_list($1) as data",[a])).data;
 assert.equal(listed.capacity,2);
 assert.equal(listed.items.find(row=>row.id===branch).enabled,true);
 const extra=randomUUID(), foreign=randomUUID();
 for(const [id,parent,slot] of [[extra,a,3],[foreign,other.restaurant,2]]){
   await db.query('insert into v2_restaurants(id,owner_id,billing_parent_id,name,access_status) values($1,$2,$3,$4,$5)',[id,parent===a?u:other.user,parent,'Test branch','active']);
   await db.query("insert into v2_branches(restaurant_id,root_id,status,slot) values($1,$2,'active',$3)",[id,parent,slot]);
   await db.query("insert into v2_members(restaurant_id,user_id,role,status) values($1,$2,'administrador','activo')",[id,u]);
 }
 assert.equal((await api(branch)).sandbox_session,true);
 assert.equal((await api(branch)).branch_capacity,2);
 assert.ok(!(await api(extra))?.sandbox_session);
 assert.ok(!(await api(foreign))?.sandbox_session);
 await db.query("update v2_branches set status='archived' where restaurant_id=$1",[branch]);assert.ok(!(await api(branch))?.sandbox_session);
 await db.query('update v2_branches set slot=null where restaurant_id=$1',[branch]);
 await as(null,null,'service_role');
 await assert.rejects(db.query('select v2_apple_restore_branch($1,$2,$3,$4)',[a,u,freshSid,branch]),/BRANCH_ACCESS/);
 await db.query('select v2_apple_restore_branch($1,$2,$3,$4)',[a,u,sid,branch]);
 await as();assert.equal((await api(branch)).sandbox_session,true);
 await db.query("update v2_members set status='inactivo' where restaurant_id=$1 and user_id=$2",[branch,u]);assert.ok(!(await api(branch))?.sandbox_session);
 assert.equal((await first(db,'select v2_operational_branch_capacity($1) as seats',[a])).seats,2);
 assert.equal((await first(db,'select v2_billing_source($1) as s',[a])).s.provider,'lemon_squeezy');
 await db.query('insert into qa_schedules values($1,$2)',[a,'Synthetic shift']);
 await db.exec('set role authenticated');
 try {assert.equal((await first(db,'select count(*)::integer as n from qa_schedules')).n,1);}
 finally {await db.exec('reset role');}
 await db.query("update v2_lemon_terminal_sources set terminal=false where restaurant_id=$1",[a]);assert.ok(!(await api()).sandbox_session);
 await db.query("update v2_lemon_terminal_sources set terminal=true where restaurant_id=$1",[a]);
 await db.query("update v2_store_purchases set checked_at=clock_timestamp() where restaurant_id=$1",[a]);assert.ok(!(await api()).sandbox_session);
 // Legacy Apple/TEST rows were written with the authenticated owner at the original
 // pre-76 checkout. A later restaurant ownership transfer must not claim that receipt.
 await db.query("update v2_payment_accounts set provider='apple',mode='test',external_subscription_id='900104',external_customer_id=null where restaurant_id=$1",[a]);
 await db.query("update v2_restaurants set lemon_subscription_id=null,lemon_customer_id=null,subscription_status='active',billing_current_period_end=now()+interval '1 day' where id=$1",[a]);
 await db.query("delete from v2_apple_identity_owners where restaurant_id=$1",[a]);
 await db.query("update v2_store_purchases set is_ended=false,product_id=$2,verified_until=$3 where restaurant_id=$1",[a,basic,new Date(tx.until)]);
 await db.query("update v2_apple_sandbox_accounts set is_active=true,is_ended=false,product_id=$2,plan_code='basic',verified_until=$3 where restaurant_id=$1",[a,basic,new Date(tx.until)]);
 await as(null,null,'service_role');assert.ok((await activate()).ends);await as();
 assert.equal((await api()).sandbox_session,true);assert.equal((await api()).plan_code,'basic');
 assert.equal((await first(db,'select count(*)::integer as n from v2_apple_identity_owners where restaurant_id=$1',[a])).n,0);
 const replacement=(await first(db,'select id from auth.sessions where user_id=$1 limit 1',[other.user])).id;
 await db.query('update v2_restaurants set owner_id=$2 where id=$1',[a,other.user]);
 await db.query("insert into v2_members(restaurant_id,user_id,role,status) values($1,$2,'administrador','activo')",[a,other.user]);
 await as(null,null,'service_role');
 await assert.rejects(activate(replacement,basic,a,other.user),/STORE_SESSION_INELIGIBLE/);
 await as(replacement,other.user);assert.ok(!(await api()).sandbox_session);
 await as();assert.ok(!(await api())?.sandbox_session);

});
