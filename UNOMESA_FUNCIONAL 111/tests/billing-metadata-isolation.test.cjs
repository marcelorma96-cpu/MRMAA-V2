const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const installed = require('./fixtures/billing-installed-access.json');
const currentMetadata = require('./fixtures/billing-diagnostic-2026-11-28.json').definitions;
const sql = fs.readFileSync('74_AISLAMIENTO_METADATOS_FACTURACION.sql','utf8');
const id = n => `11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const a=id(1), b=id(2), branch=id(3), sibling=id(4);
const owner=id(11), outsider=id(12), staff=id(13), operator=id(14), support=id(15);

async function setup() {
 const db=new PGlite();
 await db.exec(`
  create role anon;create role authenticated;create role service_role;create schema auth;
  create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
  create function auth.role() returns text language sql as $$select coalesce(nullif(current_setting('test.jwt_role',true),''),'authenticated')$$;
  create function v2_session_alive() returns boolean language sql as $$select coalesce(nullif(current_setting('test.alive',true),''),'true')::boolean$$;
  create function v2_mfa_session_allowed() returns boolean language sql as $$select coalesce(nullif(current_setting('test.mfa',true),''),'true')::boolean$$;
  create function v2_is_support_agent() returns boolean language sql as $$select auth.uid()='${support}'::uuid$$;
  create table auth.users(id uuid primary key,email_confirmed_at timestamptz,creator boolean default false);
  create function v2_is_creator_identity(p uuid) returns boolean language sql security definer set search_path='' as $$select creator from auth.users where id=p$$;
  create table v2_restaurants(id uuid primary key,owner_id uuid,name text,billing_parent_id uuid,plan_code text default 'advanced',
   trial_ends_at timestamptz default now()+interval '10 days',subscription_status text default 'active',access_status text default 'active',
   billing_enforcement_enabled boolean default true,grace_ends_at timestamptz,export_until timestamptz,deletion_scheduled_at timestamptz,
   billing_cycle text default 'month',billing_current_period_end timestamptz default now()+interval '1 month',
   billing_cancel_at_period_end boolean default false,billing_exempt_user_id uuid);
  create table v2_members(restaurant_id uuid,user_id uuid,role text,status text,primary key(restaurant_id,user_id));
  create table v2_branches(restaurant_id uuid primary key,root_id uuid,status text,slot integer,deleted_at timestamptz);
  create table v2_branch_entitlements(restaurant_id uuid primary key,capacity integer);
  create table v2_support_grants(restaurant_id uuid,agent_id uuid,role text,expires_at timestamptz,revoked_at timestamptz);
  create function v2_support_role(p uuid) returns text language sql security definer set search_path='' as
   $$select role from public.v2_support_grants where restaurant_id=p and agent_id=auth.uid() and revoked_at is null and expires_at>now() limit 1$$;
  create function v2_billing_exempt(uuid) returns boolean language sql as $$select false$$;
  create function v2_billing_can_write(uuid) returns boolean language sql as $$select false$$;
  create function v2_trial_access_allowed(uuid) returns boolean language sql as $$select false$$;
  insert into auth.users values('${owner}',now(),true),('${outsider}',now(),true);
  insert into v2_restaurants(id,owner_id,name,billing_parent_id,billing_exempt_user_id) values
   ('${a}','${owner}','Root A',null,'${owner}'),('${b}','${outsider}','Root B',null,'${outsider}'),
   ('${branch}','${owner}','Branch A1','${a}',null),('${sibling}','${owner}','Branch A2','${a}',null);
  insert into v2_members values('${a}','${owner}','administrador','activo'),('${branch}','${owner}','administrador','activo'),
   ('${sibling}','${owner}','administrador','activo'),('${b}','${outsider}','administrador','activo'),
   ('${branch}','${staff}','operacion','activo'),('${a}','${operator}','operacion','activo');
  insert into v2_branches values('${branch}','${a}','active',2,null),('${sibling}','${a}','active',3,null);
  insert into v2_branch_entitlements values('${a}',3),('${b}',1);
  insert into v2_support_grants values('${branch}','${support}','gerente',now()+interval '1 hour',null);
 `);
 for(const name of ['v2_billing_exempt_single','v2_billing_can_write_single','v2_trial_access_allowed_single','v2_account_billing_single',
  'v2_effective_membership','v2_billing_root','v2_branch_capacity','v2_branch_enabled',
  'v2_billing_exempt','v2_billing_can_write','v2_trial_access_allowed','v2_account_billing']) await db.exec(installed[name]);
 for(const name of ['v2_plan_user_limit','v2_plan_has_schedules']) await db.exec(currentMetadata[name]);
 await db.exec(`
  revoke all on function v2_billing_root(uuid),v2_branch_capacity(uuid),v2_branch_enabled(uuid),v2_billing_exempt_single(uuid),
   v2_billing_can_write_single(uuid),v2_trial_access_allowed_single(uuid),v2_account_billing_single(uuid) from public,authenticated,anon;
  revoke all on function v2_billing_exempt(uuid),v2_billing_can_write(uuid),v2_trial_access_allowed(uuid),v2_account_billing(uuid) from public,anon;
  grant execute on function v2_billing_exempt(uuid),v2_billing_can_write(uuid),v2_trial_access_allowed(uuid),v2_account_billing(uuid) to authenticated,service_role;
 `);
 return db;
}

test('74 preserves billing behavior while denying cross-company metadata and unauthorized siblings',async t=>{
 const db=await setup();
 const become=async(user,jwtRole='authenticated')=>{
  await db.exec('reset role');
  await db.query("select set_config('test.uid',$1,false),set_config('test.jwt_role',$2,false)",[user||'',jwtRole]);
  await db.exec(`set role ${jwtRole}`);
 };
 const flags=async business=>(await db.query('select v2_billing_exempt($1) exempt,v2_billing_can_write($1) writable,v2_trial_access_allowed($1) trial',[business])).rows[0];
 const billing=async business=>(await db.query('select v2_account_billing($1) data',[business])).rows[0].data;
 const plan=async business=>(await db.query('select v2_plan_user_limit($1) users,v2_plan_has_schedules($1) schedules',[business])).rows[0];
 const none={exempt:false,writable:false,trial:false};
 const all={exempt:true,writable:true,trial:true};
 const state=async()=>{
  await db.exec('reset role');
  return (await db.query(`select jsonb_build_object('restaurants',(select jsonb_agg(r order by id) from v2_restaurants r),
   'members',(select jsonb_agg(m order by restaurant_id,user_id) from v2_members m),'branches',(select jsonb_agg(b order by restaurant_id) from v2_branches b),
   'support',(select jsonb_agg(g order by restaurant_id,agent_id) from v2_support_grants g)) data`)).rows[0].data;
 };
 try {
  let beforeOwner,beforeBranch;
  await t.test('reproduces the prior leak, installs twice, changes no business data',async()=>{
   await become(owner);assert.deepEqual(await flags(b),all);beforeOwner=await billing(a);
   await become(staff);beforeBranch=await billing(branch);const before=await state();
   await db.exec(sql);await db.exec(sql);assert.deepEqual(await state(),before);
   await become(owner);assert.deepEqual(await flags(b),none);assert.deepEqual(await billing(a),beforeOwner);
   await become(staff);assert.deepEqual(await billing(branch),beforeBranch);
  });
  await t.test('legitimate owner/operator and branch member retain their exact billing calculation',async()=>{
   await become(owner);assert.deepEqual(await flags(a),all);assert.deepEqual(await flags(branch),all);assert.deepEqual(await flags(sibling),all);
   await become(operator);assert.deepEqual(await flags(a),all);assert.deepEqual(await flags(b),none);assert.deepEqual(await plan(a),{users:2147483647,schedules:true});await assert.rejects(plan(b),e=>e.code==='42501');
   await become(staff);assert.deepEqual(await flags(branch),all);assert.deepEqual(await flags(a),all);assert.deepEqual(await plan(branch),{users:2147483647,schedules:true});assert.deepEqual(await plan(a),{users:2147483647,schedules:true});await assert.rejects(plan(sibling),e=>e.code==='42501');
   assert.deepEqual(await flags(sibling),none);assert.equal(await billing(sibling),null);assert.deepEqual(await flags(b),none);
   await become(outsider);assert.deepEqual(await flags(b),all);assert.deepEqual(await flags(a),none);assert.deepEqual(await flags(branch),none);
  });
  await t.test('MFA denial, revoked session, inactive membership and missing identity fail closed',async()=>{
   await become(staff);await db.exec("set test.mfa='false'");assert.deepEqual(await flags(branch),none);assert.deepEqual(await flags(a),none);
   await db.exec("set test.mfa='true';set test.alive='false'");assert.deepEqual(await flags(branch),none);assert.deepEqual(await flags(a),none);
   await db.exec("set test.alive='true';reset role");await db.query("update v2_members set status='inactivo' where user_id=$1",[staff]);
   await become(staff);assert.deepEqual(await flags(branch),none);assert.deepEqual(await flags(a),none);
   await db.exec('reset role');await db.query("update v2_members set status='activo' where user_id=$1",[staff]);
   await become(null);assert.deepEqual(await flags(a),none);
  });
  await t.test('support follows its effective grant, including expiration/revocation and company boundaries',async()=>{
   await become(support);assert.deepEqual(await flags(branch),all);assert.deepEqual(await flags(a),all);assert.deepEqual(await flags(sibling),none);assert.deepEqual(await flags(b),none);
   await db.exec('reset role');await db.query('update v2_support_grants set expires_at=now()-interval \'1 second\'');
   await become(support);assert.deepEqual(await flags(branch),none);assert.deepEqual(await flags(a),none);
   await db.exec("reset role;update v2_support_grants set expires_at=now()+interval '1 hour',revoked_at=now()");
   await become(support);assert.deepEqual(await flags(branch),none);assert.deepEqual(await flags(a),none);
  });
  await t.test('archiving retains read access to exempt accounts; trash preserves the old denial',async()=>{
   await db.exec('reset role');await db.query("update v2_restaurants set trial_ends_at=now()-interval '1 day',billing_current_period_end=null where id=$1",[a]);
   await db.query("update v2_branches set status='archived' where restaurant_id=$1",[branch]);
   await become(staff);assert.deepEqual(await flags(branch),{exempt:true,writable:false,trial:true});
   const archived=await billing(branch);assert.equal(archived.branch_can_read,true);assert.equal(archived.can_write,false);assert.equal(archived.trial_exempt,true);assert.deepEqual(await plan(branch),{users:2147483647,schedules:true});
   await db.exec('reset role');await db.query('update v2_branches set deleted_at=now() where restaurant_id=$1',[branch]);
   await become(staff);assert.equal((await flags(branch)).trial,false);assert.deepEqual(await flags(a),none);
   await db.exec('reset role');await db.query("update v2_branches set status='active',deleted_at=null where restaurant_id=$1",[branch]);
  });
  await t.test('trial expiration and active trial keep their original meanings',async()=>{
   await db.exec('reset role');await db.query('update v2_restaurants set billing_exempt_user_id=null where id=$1',[a]);
   await become(operator);assert.deepEqual(await flags(a),none);
   await db.exec('reset role');await db.query("update v2_restaurants set trial_ends_at=now()+interval '1 day' where id=$1",[a]);
   await become(operator);assert.deepEqual(await flags(a),{exempt:false,writable:true,trial:true});
  });
  await t.test('service JWT preserves internal calls; anon and direct private-helper execution are denied',async()=>{
   await become(null,'service_role');assert.deepEqual(await flags(b),all);assert.equal((await flags(a)).writable,true);
   await assert.rejects(db.query('select v2_billing_metadata_access($1)',[a]),/permission denied/);
   await become(owner);await assert.rejects(db.query('select v2_billing_metadata_access($1)',[a]),/permission denied/);
   await become(null,'anon');await assert.rejects(flags(a),/permission denied/);
  });
  await t.test('service-only Google and Apple bootstrap still create membership before user billing access',async()=>{
   await db.exec(`reset role;
    alter table auth.users add column email text,add column is_anonymous boolean default false,add column invited_at timestamptz,add column raw_app_meta_data jsonb;
    create table auth.identities(user_id uuid,provider text);
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());
    create table v2_device_sessions(session_id uuid,revoked_at timestamptz,idle_expires_at timestamptz,last_seen_at timestamptz);
    create table v2_legal_acceptances(user_id uuid,restaurant_id uuid,legal_version text,user_agent text,unique(user_id,legal_version));
    alter table v2_restaurants alter column id set default gen_random_uuid();
    alter table v2_restaurants add column phone text,add column country text,add column language text,add column currency text,
     add column trial_started_at timestamptz,add column settings jsonb;
    alter table v2_members add column name text,add column email text;
   `);
   const bootstrap=require('./fixtures/billing-bootstrap-functions.json');
   for(const name of ['v2_session_is_active','v2_google_registration_state','v2_google_start_trial','v2_apple_registration_state','v2_apple_start_trial']) {
    await db.exec(bootstrap[name]);
   }
   await db.exec(`revoke all on function v2_google_registration_state(uuid,uuid),v2_google_start_trial(uuid,uuid,jsonb),
    v2_apple_registration_state(uuid,uuid),v2_apple_start_trial(uuid,uuid,jsonb),v2_session_is_active(uuid,uuid) from public,anon,authenticated;
    grant execute on function v2_google_start_trial(uuid,uuid,jsonb),v2_apple_start_trial(uuid,uuid,jsonb) to service_role;`);
   for(const [provider,user,session] of [['google',id(30),id(40)],['apple',id(31),id(41)]]) {
    await db.exec('reset role');
    await db.query('insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),$3)',[user,`${provider}@example.test`,JSON.stringify({provider})]);
    await db.query('insert into auth.identities values($1,$2)',[user,provider]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,user]);
    assert.equal((await db.query('select count(*)::int n from v2_members where user_id=$1',[user])).rows[0].n,0);
    await become(null,'service_role');
    const input={accepted:true,legal_version:'2026-09-10',full_name:'Synthetic owner',country:'GT',language:'es',currency:'GTQ'};
    const created=(await db.query(`select v2_${provider}_start_trial($1,$2,$3) data`,[user,session,JSON.stringify(input)])).rows[0].data;
    assert.equal(created.created,true);
    await become(user);assert.deepEqual(await flags(created.restaurant_id),{exempt:false,writable:true,trial:true});
    assert.equal((await billing(created.restaurant_id)).is_owner,true);
   }
  });
 }finally{await db.close()}
});
