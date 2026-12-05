const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const historical=require('./fixtures/tenant-isolation-snapshot-2026-10-29.json');
const id=n=>`12345678-1234-4234-8234-${String(n).padStart(12,'0')}`;
const tenantA=id(1),tenantB=id(2),userA=id(11),userB=id(12),support=id(13);
const tables=['v2_areas','v2_clients','v2_quote_products','v2_reservation_areas','v2_employees','v2_shifts','v2_quotes','v2_reservations','v2_schedules','v2_quote_items'];
const row=(tenant,table)=>id(100+tenant*100+tables.indexOf(table));
async function setup(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function v2_mfa_session_allowed() returns boolean language sql as $$select coalesce(current_setting('test.mfa',true),'true')<>'false'$$;
 create function v2_is_support_agent() returns boolean language sql as $$select auth.uid()='${support}'::uuid$$;
 create function v2_trial_access_allowed(uuid) returns boolean language sql as $$select true$$;
 create table v2_restaurants(id uuid primary key,plan_code text);
 create table v2_members(restaurant_id uuid,user_id uuid,role text,status text);
 create table v2_support_grants(restaurant_id uuid,agent_id uuid,expires_at timestamptz,revoked_at timestamptz);
 create function v2_support_role(p uuid) returns text language sql security definer set search_path='' as $$select 'gerente' where exists(select 1 from public.v2_support_grants where restaurant_id=p and agent_id=auth.uid() and revoked_at is null and expires_at>now())$$;
 insert into v2_restaurants values('${tenantA}','advanced'),('${tenantB}','advanced');
 insert into v2_members values('${tenantA}','${userA}','administrador','activo'),('${tenantB}','${userB}','administrador','activo');
 `);
 for(const table of tables){
  const extras=table==='v2_quote_items'?',quote_id uuid references v2_quotes(id)':table==='v2_quotes'?',client_id uuid references v2_clients(id)':table==='v2_reservations'?',client_id uuid references v2_clients(id),quote_id uuid references v2_quotes(id)':table==='v2_employees'?',area_id uuid references v2_areas(id)':table==='v2_schedules'?',area_id uuid references v2_areas(id),employee_id uuid references v2_employees(id),shift_id uuid references v2_shifts(id)':'';
  await db.exec(`create table ${table}(id uuid primary key,restaurant_id uuid,name text${extras});alter table ${table} enable row level security;`);
 }
 await db.exec(historical.v2_accessible_restaurants+';'+historical.v2_guard_tenant_reference);
 for(const trigger of historical.triggers)await db.exec(trigger.definition);
 for(const p of historical.policies){const sql=`create policy "${p.name}" on public.${p.table} as ${p.permissive} for ${p.command} to ${p.roles.join(',')}${p.using?' using ('+p.using+')':''}${p.with_check?' with check ('+p.with_check+')':''}`;await db.exec(sql);}
 for(const g of historical.grants)await db.exec(`grant ${g.privilege} on ${g.schema}.${g.table} to ${g.role}`);
 for(const [n,rid]of [[0,tenantA],[1,tenantB]])for(const table of tables){
  if(table==='v2_quote_items')await db.query(`insert into ${table}(id,restaurant_id,name,quote_id)values($1,$2,$3,$4)`,[row(n,table),rid,'Tenant '+n,row(n,'v2_quotes')]);
  else await db.query(`insert into ${table}(id,restaurant_id,name)values($1,$2,$3)`,[row(n,table),rid,'Tenant '+n]);
 }
 return db;
}
async function asUser(db,user,work){await db.query("select set_config('test.uid',$1,false)",[user]);await db.exec('set role authenticated');try{return await work()}finally{await db.exec('reset role')}}
async function snapshot(db){const result={};for(const t of tables)result[t]=(await db.query(`select * from ${t} order by id`)).rows;return result;}

test('historical installed RLS isolates SELECT/INSERT/UPDATE/DELETE for ten core tables, including quote children',async()=>{
 const db=await setup();try{const before=await snapshot(db);
 for(const [who,n]of [[userA,0],[userB,1]])await asUser(db,who,async()=>{
  for(const table of tables){
   assert.deepEqual((await db.query(`select name from ${table}`)).rows,[{name:'Tenant '+n}],table+' own reads');
   assert.equal((await db.query(`update ${table} set name='foreign mutation' where id=$1 returning id`,[row(1-n,table)])).rows.length,0,table+' foreign update');
   assert.equal((await db.query(`delete from ${table} where id=$1 returning id`,[row(1-n,table)])).rows.length,0,table+' foreign delete');
   const sql=table==='v2_quote_items'?`insert into ${table}(id,restaurant_id,quote_id)values($1,$2,$3)`:`insert into ${table}(id,restaurant_id)values($1,$2)`;
   await assert.rejects(db.query(sql,table==='v2_quote_items'?[id(900),n?tenantA:tenantB,row(1-n,'v2_quotes')]:[id(900),n?tenantA:tenantB]),{code:'42501'},table+' foreign insert');
  }
 });
 assert.deepEqual(await snapshot(db),before);
 await db.exec('set role anon');for(const table of tables)await assert.rejects(db.query(`select * from ${table}`),{code:'42501'});await db.exec('reset role');
 }finally{await db.close()}
});

test('historical identity and reference triggers reject tenant moves and foreign IDs even for a privileged writer',async()=>{
 const db=await setup();try{const before=await snapshot(db);
 const links=[['v2_quotes','client_id','v2_clients'],['v2_reservations','client_id','v2_clients'],['v2_reservations','quote_id','v2_quotes'],['v2_employees','area_id','v2_areas'],['v2_schedules','area_id','v2_areas'],['v2_schedules','employee_id','v2_employees'],['v2_schedules','shift_id','v2_shifts']];
 for(const [table,col,parent]of links)await assert.rejects(db.query(`update ${table} set ${col}=$1 where id=$2`,[row(1,parent),row(0,table)]),{code:'23514'},table+'.'+col);
 for(const table of tables.filter(t=>t!=='v2_quote_items')){
  await assert.rejects(db.query(`update ${table} set restaurant_id=$1 where id=$2`,[tenantB,row(0,table)]),{code:'23514'});
  await assert.rejects(db.query(`update ${table} set id=$1 where id=$2`,[id(999),row(0,table)]),{code:'23514'});
 }
 assert.deepEqual(await snapshot(db),before);
 }finally{await db.close()}
});

test('historical policies honor inactive membership, read-only role, MFA and scoped temporary support',async()=>{
 const db=await setup();try{
 await db.query("update v2_members set status='inactivo' where user_id=$1",[userA]);
 await asUser(db,userA,async()=>{for(const table of tables)assert.equal((await db.query(`select id from ${table}`)).rows.length,0)});
 await db.query("update v2_members set status='activo',role='lectura' where user_id=$1",[userA]);
 await asUser(db,userA,async()=>{for(const table of tables){assert.equal((await db.query(`select id from ${table}`)).rows.length,1);assert.equal((await db.query(`update ${table} set name='blocked' returning id`)).rows.length,0)}});
 await db.exec("set test.mfa='false'");await asUser(db,userB,async()=>{for(const table of tables)assert.equal((await db.query(`select id from ${table}`)).rows.length,0)});await db.exec("set test.mfa='true'");
 await asUser(db,support,async()=>{for(const table of tables)assert.equal((await db.query(`select id from ${table}`)).rows.length,0)});
 await db.query("insert into v2_support_grants values($1,$2,now()+interval '1 hour',null)",[tenantA,support]);
 await asUser(db,support,async()=>{for(const table of tables)assert.deepEqual((await db.query(`select name from ${table}`)).rows,[{name:'Tenant 0'}])});
 await db.exec('update v2_support_grants set revoked_at=now()');await asUser(db,support,async()=>{for(const table of tables)assert.equal((await db.query(`select id from ${table}`)).rows.length,0)});
 }finally{await db.close()}
});

// Evidence of a remaining schema-integrity boundary, not a data-read bypass.
// The event RPC rejects this input; these historical core policies allow direct writes.
test('documents direct-write area identifier integrity gap without granting foreign reads',async()=>{
 const db=await setup();try{
 for(const table of ['v2_quotes','v2_reservations'])await db.exec(`alter table ${table} add column area_id uuid;alter table ${table} add column area_ids uuid[] not null default '{}'`);
 await asUser(db,userA,async()=>{
  assert.equal((await db.query('select id from v2_reservation_areas where id=$1',[row(1,'v2_reservation_areas')])).rows.length,0);
  for(const table of ['v2_quotes','v2_reservations']){
   const result=await db.query(`update ${table} set area_id=$1,area_ids=array[$1::uuid] where id=$2 returning area_id`,[row(1,'v2_reservation_areas'),row(0,table)]);
   assert.equal(result.rows[0].area_id,row(1,'v2_reservation_areas'));
  }
 });
 }finally{await db.close()}
});
