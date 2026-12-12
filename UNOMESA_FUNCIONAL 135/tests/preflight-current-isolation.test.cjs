const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(path.join(__dirname,'../scripts/preflight_aislamiento_actual_2026-11-28.sql'),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,A=id(101),B=id(102);
const definitions={
 v2_clients:'id uuid primary key,restaurant_id uuid,private_name text',
 v2_areas:'id uuid primary key,restaurant_id uuid',
 v2_reservation_areas:'id uuid primary key,restaurant_id uuid',
 v2_quotes:'id uuid primary key,restaurant_id uuid,client_id uuid,area_id uuid,area_ids uuid[]',
 v2_reservations:'id uuid primary key,restaurant_id uuid,client_id uuid,quote_id uuid,area_id uuid,area_ids uuid[]',
 v2_employees:'id uuid primary key,restaurant_id uuid,area_id uuid',
 v2_shifts:'id uuid primary key,restaurant_id uuid,schedule_area_ids uuid[]',
 v2_schedules:'id uuid primary key,restaurant_id uuid,area_id uuid,employee_id uuid,shift_id uuid',
 v2_floor_seatings:'reservation_id uuid,restaurant_id uuid',
 v2_floor_quote_plans:'quote_id uuid,restaurant_id uuid',
 v2_event_tasks:'id uuid,restaurant_id uuid,quote_id uuid,reservation_id uuid',
 v2_public_requests:'id uuid,restaurant_id uuid,quote_id uuid',
 v2_plan_limits:'plan_code text primary key,max_clients bigint,max_quotes bigint,max_reservations bigint',
 reservas:'id uuid primary key,name text'
};
async function setup(){const db=new PGlite();for(const [name,definition] of Object.entries(definitions))await db.exec(`create table ${name}(${definition})`);return db;}
async function snap(db){const value={};for(const name of Object.keys(definitions))value[name]=(await db.query(`select to_jsonb(t) as row from ${name} t order by to_jsonb(t)::text`)).rows;return value;}
async function report(db){const result=await db.exec(sql);return result.find(x=>x.rows?.[0]?.comprobacion).rows[0].comprobacion;}
test('current isolation preflight returns all fifteen zero checks when tables are empty and remains read-only',async()=>{const db=await setup();try{
 const before=await snap(db),r=await report(db);assert.equal(r.transaction_read_only,'on');assert.equal(r.checks.length,15);
 assert.ok(r.checks.every(x=>x.referencias_inconsistentes===0&&x.padre_inexistente===0&&x.otro_negocio===0));assert.deepEqual(r.plan_limits,[]);assert.equal(r.legacy_metadata.present,true);assert.deepEqual(await snap(db),before);
}finally{await db.close();}});
test('preflight distinguishes foreign and missing parents without returning records or running legacy triggers',async()=>{const db=await setup();try{
 for(const table of ['v2_clients','v2_areas','v2_reservation_areas'])await db.query(`insert into ${table}(id,restaurant_id) values($1,$2),($3,$4)`,[id(1),A,id(2),B]);
 await db.exec("update v2_clients set private_name='PERSONAL_DATA_MUST_NOT_APPEAR'");
 for(const [n,rid,parent] of [[1,A,1],[2,B,2],[3,A,2],[4,A,99]]){
  await db.query('insert into v2_quotes values($1,$2,$3,$3,array[$3]::uuid[])',[id(n),rid,id(parent)]);
  await db.query('insert into v2_reservations values($1,$2,$3,$3,$3,array[$3]::uuid[])',[id(n),rid,id(parent)]);
  await db.query('insert into v2_employees values($1,$2,$3)',[id(n),rid,id(parent)]);
  await db.query('insert into v2_shifts values($1,$2,array[$3]::uuid[])',[id(n),rid,id(parent)]);
 }
 for(const [n,parent] of [[1,2],[2,99]]){
  await db.query('insert into v2_schedules values($1,$2,$3,$3,$3)',[id(n),A,id(parent)]);
  await db.query('insert into v2_floor_seatings values($1,$2)',[id(parent),A]);
  await db.query('insert into v2_floor_quote_plans values($1,$2)',[id(parent),A]);
  await db.query('insert into v2_event_tasks values($1,$2,$3,$3)',[id(n),A,id(parent)]);
  await db.query('insert into v2_public_requests values($1,$2,$3)',[id(n),A,id(parent)]);
 }
 await db.exec(`insert into reservas values('${id(7)}','LEGACY_PERSONAL_NAME_MUST_NOT_APPEAR');
 create function legacy_no_execution() returns trigger language plpgsql as $$begin raise exception 'Must never execute during preflight';end$$;
 create trigger legacy_insert before insert on reservas for each row execute function legacy_no_execution();
 alter table reservas enable row level security;create policy reservas_insert on reservas for insert with check(true);
 insert into v2_plan_limits values('basic',10,20,30),('advanced',null,null,null);`);
 const before=await snap(db),r=await report(db);assert.equal(r.transaction_read_only,'on');assert.equal(r.checks.length,15);
 for(const c of r.checks){assert.equal(c.referencias_inconsistentes,2,c.relacion);assert.equal(c.padre_inexistente,1,c.relacion);assert.equal(c.otro_negocio,1,c.relacion);}
 assert.deepEqual(r.plan_limits,[{plan_code:'advanced',max_clients:null,max_quotes:null,max_reservations:null},{plan_code:'basic',max_clients:10,max_quotes:20,max_reservations:30}]);
 assert.equal(r.legacy_metadata.triggers[0].function_name,'legacy_no_execution');assert.match(r.legacy_metadata.triggers[0].function_definition,/Must never execute/);assert.equal(r.legacy_metadata.policies[0].with_check,'true');
 const serialized=JSON.stringify(r);assert.doesNotMatch(serialized,/PERSONAL_DATA_MUST_NOT_APPEAR|LEGACY_PERSONAL_NAME_MUST_NOT_APPEAR/);for(const n of [1,2,3,4,7,99,101,102])assert.ok(!serialized.includes(id(n)),'No row IDs should be exported');assert.deepEqual(await snap(db),before);
}finally{await db.close();}});
