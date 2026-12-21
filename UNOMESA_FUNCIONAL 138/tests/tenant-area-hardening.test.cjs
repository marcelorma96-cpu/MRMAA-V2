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


const areaSQL=fs.readFileSync(path.join(__dirname,'../75_AISLAMIENTO_AREAS_EVENTOS.sql'),'utf8');
async function areasSetup(){const db=await setup();for(const t of ['v2_quotes','v2_reservations'])await db.exec(`alter table ${t} add column area_id uuid;alter table ${t} add column area_ids uuid[] not null default '{}'`);await db.exec('alter table v2_reservation_areas add column deleted_at timestamptz');await db.query('insert into v2_reservation_areas(id,restaurant_id,name,deleted_at) values($1,$2,$3,null),($4,$2,$5,now())',[id(801),tenantA,'Second own area',id(802),'Soft deleted own area']);return db;}
async function foreignDenied(db,sql,args){await assert.rejects(db.query(sql,args),{code:'23514'});}

test('75 closes authenticated direct area crossing and installs twice without changing historical rows or functions',async t=>{const db=await areasSetup();try{
 await t.test('before75 both foreign INSERT and UPDATE are accepted on own events but foreign areas stay invisible',async()=>{
  await asUser(db,userA,async()=>{for(const [n,table]of ['v2_quotes','v2_reservations'].entries()){
   const result=await db.query(`update ${table} set area_id=$1,area_ids=array[$1::uuid] where id=$2 returning id`,[row(1,'v2_reservation_areas'),row(0,table)]);assert.equal(result.rows.length,1);
   await db.query(`insert into ${table}(id,restaurant_id,name,area_id,area_ids) values($1,$2,'Legacy missing',$3,array[$3::uuid])`,[id(901+n),tenantA,id(999)]);
  }assert.equal((await db.query('select id from v2_reservation_areas where restaurant_id=$1',[tenantB])).rows.length,0);});
 });
 const before=await snapshot(db),functions=(await db.query("select proname,pg_get_functiondef(oid) def,proacl::text from pg_proc where proname like 'v2_%' order by oid")).rows;
 await db.exec(areaSQL);await db.exec(areaSQL);assert.deepEqual(await snapshot(db),before);
 assert.deepEqual((await db.query("select proname,pg_get_functiondef(oid) def,proacl::text from pg_proc where proname like 'v2_%' and proname<>'v2_guard_event_area_tenant' order by oid")).rows,functions);
 const result=await db.exec(fs.readFileSync(path.join(__dirname,'../scripts/preflight_areas_eventos_2026-11-28.sql'),'utf8'));assert.deepEqual(result.find(x=>x.rows?.length===2).rows.map(x=>Number(x.eventos_con_referencias_inconsistentes)),[2,2]);
 await t.test('after75 foreign INSERT and changed area UPDATE are rejected for authenticated A and B',async()=>{
  for(const [who,n,rid]of [[userA,0,tenantA],[userB,1,tenantB]])await asUser(db,who,async()=>{for(const table of ['v2_quotes','v2_reservations']){
   const parent=row(1-n,'v2_reservation_areas');
   await foreignDenied(db,`insert into ${table}(id,restaurant_id,area_id,area_ids)values($1,$2,$3,array[$3::uuid])`,[id(950),rid,parent]);
   // A's legacy foreign area is deliberately unchanged. A different mixed array must fail.
   await foreignDenied(db,`update ${table} set area_ids=array[$1::uuid,$2::uuid] where id=$3`,[parent,row(n,'v2_reservation_areas'),row(n,table)]);
  }});
 });
 await t.test('unchanged foreign/missing legacy references can still update ordinary fields',async()=>{
  await asUser(db,userA,async()=>{for(const [n,table]of ['v2_quotes','v2_reservations'].entries()){
   for(const target of [row(0,table),id(901+n)]){const r=await db.query(`update ${table} set name='Allowed ordinary edit',area_id=area_id,area_ids=area_ids where id=$1 returning id`,[target]);assert.equal(r.rows.length,1);}
  }});
 });
 await t.test('valid single/multi/duplicate/soft-deleted areas preserve values; clearing and relinking work',async()=>{
  await asUser(db,userA,async()=>{for(const [n,table]of ['v2_quotes','v2_reservations'].entries()){
   const arr=[row(0,'v2_reservation_areas'),id(801),id(801),null,id(802)];
   await db.query(`update ${table} set area_id=$1,area_ids=$2 where id=$3`,[id(802),arr,row(0,table)]);
   assert.deepEqual((await db.query(`select area_ids from ${table} where id=$1`,[row(0,table)])).rows[0].area_ids,arr);
   await db.query(`update ${table} set area_id=null,area_ids='{}' where id=$1`,[id(901+n)]);
   await db.query(`update ${table} set area_id=$1,area_ids=array[$1::uuid] where id=$2`,[id(801),id(901+n)]);
   await db.query(`insert into ${table}(id,restaurant_id,area_id,area_ids)values($1,$2,null,'{}')`,[id(970+n),tenantA]);
   await db.query(`insert into ${table}(id,restaurant_id,area_id,area_ids)values($1,$2,$3,array[$3::uuid])`,[id(980+n),tenantA,id(801)]);
   await db.query(`insert into ${table}(id,restaurant_id,area_id,area_ids)values($1,$2,$3,$4)`,[id(985+n),tenantA,id(802),arr]);
   await foreignDenied(db,`update ${table} set area_id=$1 where id=$2`,[id(999),row(0,table)]);
  }});
 });
 await t.test('an invalid second row rolls back the whole authenticated statement',async()=>{
  const before=await snapshot(db);await asUser(db,userA,async()=>{await foreignDenied(db,`insert into v2_quotes(id,restaurant_id,area_id) values($1,$2,$3),($4,$2,$5)`,[id(991),tenantA,id(801),id(992),row(1,'v2_reservation_areas')]);});assert.deepEqual(await snapshot(db),before);
 });
 await t.test('parent tenant/identity remain immutable; helper cannot be called by clients',async()=>{
  await foreignDenied(db,'update v2_reservation_areas set restaurant_id=$1 where id=$2',[tenantB,id(801)]);
  await foreignDenied(db,'update v2_reservation_areas set id=$1 where id=$2',[id(999),id(801)]);
  for(const role of ['anon','authenticated']){await db.exec(`set role ${role}`);await assert.rejects(db.query('select v2_guard_event_area_tenant()'),{code:'42501'});await db.exec('reset role');}
 });
 }finally{await db.close();}});

test('75 fails atomically for missing parent guard and incompatible UUID array schema',async()=>{const db=await areasSetup();try{
 const trigger=historical.triggers.find(x=>x.table==='v2_reservation_areas');await db.exec(`drop trigger ${trigger.name} on v2_reservation_areas`);const before=await snapshot(db);
 await assert.rejects(db.exec(areaSQL),/Falta la protección de identidad/);await db.exec('rollback');assert.deepEqual(await snapshot(db),before);assert.equal((await db.query("select to_regprocedure('public.v2_guard_event_area_tenant()') f")).rows[0].f,null);
 await db.exec(trigger.definition);await db.exec('alter table v2_quotes alter column area_ids drop default;alter table v2_quotes alter column area_ids type text[] using area_ids::text[]');
 await assert.rejects(db.exec(areaSQL),/Faltan columnas UUID/);await db.exec('rollback');assert.equal((await db.query("select to_regprocedure('public.v2_guard_event_area_tenant()') f")).rows[0].f,null);assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname='v2_event_area_tenant'")).rows[0].n,0);
 }finally{await db.close();}});
