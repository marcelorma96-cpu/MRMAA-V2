const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const fixture=require('./fixtures/billing-diagnostic-2026-11-28.json');
const sql74=fs.readFileSync('74_AISLAMIENTO_METADATOS_FACTURACION.sql','utf8');
const id=n=>`22222222-2222-4222-8222-${String(n).padStart(12,'0')}`;
const a=id(1),b=id(2),owner=id(11),other=id(12),beforeUser=id(13),afterUser=id(14),orphanOwner=id(15),invitee=id(16);
const support='90ea24b3-8387-452f-a603-c6d61a359f10';

async function setup(){
 const db=new PGlite();
 await db.exec(`
 create role anon; create role authenticated; create role service_role; create schema auth;
 create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql as $$select (auth.jwt()->>'sub')::uuid$$;
 create function auth.role() returns text language sql as $$select auth.jwt()->>'role'$$;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,invited_at timestamptz,
  created_at timestamptz default now(),raw_user_meta_data jsonb default '{}');
 create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());
 create table auth.mfa_factors(user_id uuid,status text);
 create table v2_device_sessions(session_id uuid,revoked_at timestamptz,idle_expires_at timestamptz,last_seen_at timestamptz);
 create table v2_email_security(user_id uuid,enabled boolean);
 create table v2_email_sessions(user_id uuid,session_id uuid,email text,verified_at timestamptz);
 create table v2_support_agents(user_id uuid,email text,enabled boolean);
 create table v2_creator_identity(user_id uuid);
 create table v2_restaurants(id uuid primary key default gen_random_uuid(),owner_id uuid,name text,phone text,country text,language text,currency text,
  plan_code text,billing_cycle text,billing_parent_id uuid,trial_started_at timestamptz,trial_ends_at timestamptz,subscription_status text,
  access_status text,billing_enforcement_enabled boolean default true,billing_exempt_user_id uuid,billing_current_period_end timestamptz,
  grace_ends_at timestamptz,deletion_scheduled_at timestamptz);
 create table v2_members(restaurant_id uuid,user_id uuid,name text,email text,role text,status text,invite_token_hash text,primary key(restaurant_id,user_id));
 create table v2_branches(restaurant_id uuid primary key,root_id uuid,status text,slot integer,deleted_at timestamptz);
 create table v2_branch_entitlements(restaurant_id uuid primary key,capacity integer);
 create table v2_support_grants(restaurant_id uuid,agent_id uuid,permission text,expires_at timestamptz,revoked_at timestamptz);
 create table v2_demo_access_grants(restaurant_id uuid,owner_id uuid,revoked_at timestamptz);
 create table v2_registration_intents(token uuid primary key,email text,created_at timestamptz default now(),consumed_at timestamptz,user_id uuid,
  restaurant_name text,phone text,country text,language text,currency text,plan_code text,billing_cycle text,full_name text);
 create table v2_legal_acceptances(user_id uuid,restaurant_id uuid,legal_version text,user_agent text,unique(user_id,legal_version));
 create function v2_billing_exempt(uuid) returns boolean language sql as $$select false$$;
 create function v2_billing_can_write(uuid) returns boolean language sql as $$select false$$;
 create function v2_trial_access_allowed(uuid) returns boolean language sql as $$select false$$;
 `);
 const order=['v2_session_is_active','v2_session_alive','v2_is_support_agent','v2_mfa_session_allowed','v2_support_role','v2_effective_membership',
  'v2_is_creator_identity','v2_billing_exempt_before_demo','v2_billing_exempt_single','v2_billing_can_write_single','v2_trial_access_allowed_single',
  'v2_billing_root','v2_branch_capacity','v2_branch_enabled','v2_billing_exempt','v2_billing_can_write','v2_trial_access_allowed',
  'v2_plan_user_limit','v2_plan_has_schedules','v2_accept_legal','v2_guard_paid_write','v2_guard_member_limit','v2_finish_registration','v2_team_invitation'];
 for(const n of order) await db.exec(fixture.definitions[n]);
 await db.exec(`
 create trigger v2_paid_write before insert or update or delete on v2_restaurants for each row execute function v2_guard_paid_write();
 create trigger v2_member_plan_limit before insert or update on v2_members for each row execute function v2_guard_member_limit();
 create trigger v2_paid_write before insert or update or delete on v2_members for each row execute function v2_guard_paid_write();
 revoke all on function v2_finish_registration() from public,anon,service_role;
 grant execute on function v2_finish_registration() to authenticated;
 revoke all on function v2_team_invitation(uuid,uuid,text,text,text) from public,anon,authenticated;
 grant execute on function v2_team_invitation(uuid,uuid,text,text,text) to service_role;
 insert into v2_restaurants(id,owner_id,name,plan_code,trial_ends_at,access_status) values
  ('${a}','${owner}','Synthetic A','advanced',now()+interval '10 days','trialing'),
  ('${b}','${other}','Synthetic B','basic',now()+interval '10 days','trialing');
 insert into v2_members(restaurant_id,user_id,role,status) values
  ('${a}','${owner}','administrador','activo'),('${b}','${other}','administrador','activo');
 `);
 return db;
}

test('current diagnostic registration and triggers remain atomic and authorized after revised SQL74',async t=>{
 const db=await setup();let beforeRid,afterRid;
 const session=user=>user===support?id(99):id(Number(user.slice(-12))+100);
 const become=async(user,role='authenticated')=>{
  await db.exec('reset role');
  await db.query("select set_config('test.jwt',$1,false)",[JSON.stringify({role,...(user?{sub:user,session_id:session(user),amr:[{method:'password'}]}:{})})]);
  await db.exec(`set role ${role}`);
 };
 const service=()=>become(null,'service_role');
 const control=async()=>{await service();await db.exec('reset role');};
 const user=async(uid,email,token)=>{
  await control();
  await db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),$3)',[uid,email,JSON.stringify(token?{registration_token:token}:{})]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session(uid),uid]);
 };
 const intent=async(uid,n)=>{
  const token=id(n),email=`registration${n}@example.test`;
  await user(uid,email,token);
  await db.query(`insert into v2_registration_intents(token,email,restaurant_name,phone,country,language,currency,plan_code,billing_cycle,full_name)
   values($1,$2,'Synthetic new root','55550000','GT','es','GTQ','basic','month','Synthetic owner')`,[token,email]);
 };
 const flags=async rid=>(await db.query('select v2_billing_exempt($1) exempt,v2_billing_can_write($1) writable,v2_trial_access_allowed($1) readable',[rid])).rows[0];
 const plan=async rid=>(await db.query('select v2_plan_user_limit($1) users,v2_plan_has_schedules($1) schedules',[rid])).rows[0];
 const state=async()=>{
  await control();
  return (await db.query(`select jsonb_build_object(
   'restaurants',(select jsonb_agg(r order by id) from v2_restaurants r),
   'members',(select jsonb_agg(m order by restaurant_id,user_id) from v2_members m),
   'intents',(select jsonb_agg(i order by token) from v2_registration_intents i),
   'legal',(select jsonb_agg(l order by user_id,legal_version) from v2_legal_acceptances l)) data`)).rows[0].data;
 };
 const denied=e=>e.code==='42501';
 try{
  await user(owner,'owner-a@example.test');await user(other,'owner-b@example.test');
  await t.test('current unrestricted plan helpers expose another company before the patch',async()=>{
   await become(owner);assert.deepEqual(await plan(b),{users:1,schedules:false});
   await control();await db.query("update v2_restaurants set plan_code='advanced' where id=$1",[b]);
   await become(owner);assert.deepEqual(await plan(b),{users:15,schedules:true});
   await control();await db.query("update v2_restaurants set plan_code='basic' where id=$1",[b]);
  });
  await t.test('exact installed email finalizer succeeds before SQL74 with real limit/paid guards',async()=>{
   await intent(beforeUser,201);await become(beforeUser);
   beforeRid=(await db.query('select v2_finish_registration() rid')).rows[0].rid;
   assert.deepEqual(await plan(beforeRid),{users:1,schedules:false});
   assert.deepEqual(await flags(beforeRid),{exempt:false,writable:true,readable:true});
   await control();assert.equal((await db.query('select count(*)::int n from v2_members where restaurant_id=$1',[beforeRid])).rows[0].n,1);
  });
  await t.test('the prior delivered SQL74 reproduces a first-membership rejection without partial registration',async()=>{
   await intent(afterUser,202);const before=await state();await db.exec(fixture.prior_patch_sql74);
   assert.deepEqual(await state(),before);await become(afterUser);
   await assert.rejects(db.query('select v2_finish_registration() rid'),/Su prueba/);
   assert.deepEqual(await state(),before);
  });
  await t.test('revised SQL74 installs twice without changing rows or the installed registration/guard calculations',async()=>{
   const before=await state();
   const query="select proname,prosrc from pg_proc where proname=any($1::text[]) order by proname";
   const untouched=['v2_finish_registration','v2_guard_paid_write','v2_guard_member_limit','v2_billing_exempt_single','v2_billing_can_write_single','v2_trial_access_allowed_single','v2_support_role','v2_mfa_session_allowed'];
   const definitions=(await db.query(query,[untouched])).rows;
   await db.exec(sql74);await db.exec(sql74);
   assert.deepEqual(await state(),before);assert.deepEqual((await db.query(query,[untouched])).rows,definitions);
  });
  await t.test('email bootstrap succeeds after the fix and the Basic one-user limit still rejects a second member',async()=>{
   await become(afterUser);afterRid=(await db.query('select v2_finish_registration() rid')).rows[0].rid;
   assert.deepEqual(await plan(afterRid),{users:1,schedules:false});
   assert.deepEqual(await flags(afterRid),{exempt:false,writable:true,readable:true});
   // A trusted write with the authenticated caller preserved exercises the exact BEFORE triggers.
   await db.exec('reset role');
   await assert.rejects(db.query("insert into v2_members(restaurant_id,user_id,role,status) values($1,$2,'lectura','invitado')",[afterRid,id(30)]),/usuarios/);
   assert.equal((await db.query('select count(*)::int n from v2_members where restaurant_id=$1',[afterRid])).rows[0].n,1);
   assert.equal((await db.query('select consumed_at is not null consumed from v2_registration_intents where token=$1',[id(202)])).rows[0].consumed,true);
  });
  await t.test('cross-company helpers deny access and an inactive owner with an existing membership gets no bootstrap exception',async()=>{
   await become(owner);assert.deepEqual(await plan(a),{users:15,schedules:true});
   await assert.rejects(plan(b),denied);assert.deepEqual(await flags(b),{exempt:false,writable:false,readable:false});
   await control();await db.query("update v2_members set status='inactivo' where restaurant_id=$1 and user_id=$2",[beforeRid,beforeUser]);
   await become(beforeUser);assert.deepEqual(await flags(beforeRid),{exempt:false,writable:false,readable:false});await assert.rejects(plan(beforeRid),denied);
  });
  await t.test('bootstrap is only for the root owner and still enforces actual trial expiration, MFA and session revocation',async()=>{
   await user(orphanOwner,'orphan@example.test');await control();
   const orphan=id(301);await db.query("insert into v2_restaurants(id,owner_id,name,plan_code,trial_ends_at,access_status) values($1,$2,'Empty synthetic root','basic',now()-interval '1 day','trialing')",[orphan,orphanOwner]);
   await become(orphanOwner);assert.deepEqual(await flags(orphan),{exempt:false,writable:false,readable:false});assert.deepEqual(await plan(orphan),{users:1,schedules:false});
   await become(owner);assert.deepEqual(await flags(orphan),{exempt:false,writable:false,readable:false});await assert.rejects(plan(orphan),denied);
   await control();await db.query('insert into v2_email_security values($1,true)',[orphanOwner]);
   await become(orphanOwner);await assert.rejects(plan(orphan),denied);
   await control();await db.query('delete from v2_email_security where user_id=$1',[orphanOwner]);
   await db.query('insert into v2_device_sessions(session_id,revoked_at) values($1,now())',[session(orphanOwner)]);
   await become(orphanOwner);await assert.rejects(plan(orphan),denied);
  });
  await t.test('invited user stays denied until the actual service-only claim/complete path activates membership',async()=>{
   await user(invitee,'invitee@example.test');await control();const hash='a'.repeat(64),claim='b'.repeat(64);
   await db.query("insert into v2_members(restaurant_id,user_id,role,status,invite_token_hash) values($1,$2,'operacion','invitado',$3)",[a,invitee,hash]);
   await become(invitee);await assert.rejects(plan(a),denied);assert.deepEqual(await flags(a),{exempt:false,writable:false,readable:false});
   await assert.rejects(db.query("select v2_team_invitation($1,$2,$3,'claim',$4)",[a,invitee,hash,claim]),denied);
   await service();await db.query("select v2_team_invitation($1,$2,$3,'claim',$4)",[a,invitee,hash,claim]);
   await db.query("select v2_team_invitation($1,$2,$3,'complete',null)",[a,invitee,claim]);
   await become(invitee);assert.deepEqual(await plan(a),{users:15,schedules:true});assert.equal((await flags(a)).writable,true);
  });
  await t.test('actual support/MFA helpers have no billing recursion and revoke metadata access with the grant',async()=>{
   await user(support,'support@unomesa.com');await control();
   await db.query("insert into v2_support_agents values($1,'support@unomesa.com',true)",[support]);
   await db.query("insert into v2_email_sessions values($1,$2,'support@unomesa.com',now())",[support,session(support)]);
   await db.query("insert into v2_support_grants values($1,$2,'edit',now()+interval '1 hour',null)",[a,support]);
   await become(support);assert.deepEqual(await plan(a),{users:15,schedules:true});assert.equal((await flags(a)).writable,true);await assert.rejects(plan(b),denied);
   await control();await db.query('update v2_support_grants set revoked_at=now() where agent_id=$1',[support]);
   await become(support);await assert.rejects(plan(a),denied);assert.equal((await flags(a)).writable,false);
  });
  await t.test('the current demo exemption overlay remains effective only for the authorized business',async()=>{
   await control();await db.query('insert into v2_demo_access_grants values($1,$2,null)',[a,owner]);
   await db.query("update v2_restaurants set trial_ends_at=now()-interval '1 day',billing_current_period_end=null where id=$1",[a]);
   await become(owner);assert.deepEqual(await plan(a),{users:2147483647,schedules:true});
   assert.deepEqual(await flags(a),{exempt:true,writable:true,readable:true});
   await become(other);assert.deepEqual(await flags(a),{exempt:false,writable:false,readable:false});await assert.rejects(plan(a),denied);
  });
  await t.test('service retains exact plan calculations, while anon and direct private-gate invocation remain denied',async()=>{
   await service();assert.deepEqual(await plan(b),{users:1,schedules:false});assert.equal((await flags(b)).writable,true);
   await assert.rejects(db.query('select v2_billing_metadata_access($1)',[b]),denied);
   await become(null,'anon');await assert.rejects(plan(a),denied);await assert.rejects(flags(a),denied);
  });
 }finally{await db.close();}
});
