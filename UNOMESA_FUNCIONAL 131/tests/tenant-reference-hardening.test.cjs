const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {database,rpc,save,quote,snapshot,rid,other,id,floor,payload}=require('./helpers/floor-database.cjs');
const root=path.resolve(__dirname,'..'),sql=fs.readFileSync(path.join(root,'73_AISLAMIENTO_REFERENCIAS.sql'),'utf8');
const historical=require('./fixtures/tenant-isolation-snapshot-2026-10-29.json');
const tables=['v2_floor_seatings','v2_floor_quote_plans','v2_event_tasks','v2_public_requests'];
async function setup({guard=true}={}){
 const db=await database();
 await db.exec('create role service_role bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])');
 for(const file of ['49_SEGUIMIENTO_EVENTOS.sql','50_PAGINA_PUBLICA.sql'])await db.exec(fs.readFileSync(path.join(root,file),'utf8'));
 if(guard){await db.exec(historical.v2_guard_tenant_reference);for(const t of historical.triggers.filter(x=>['v2_quotes','v2_reservations'].includes(x.table)))await db.exec(t.definition);}
 await db.query('insert into v2_quotes(id,restaurant_id,client_name) values($1,$2,$3),($4,$5,$6)',[id(101),rid,'A',id(102),other,'B']);
 await db.query('insert into v2_reservations(id,restaurant_id,client_name) values($1,$2,$3),($4,$5,$6)',[id(201),rid,'A',id(202),other,'B']);
 // Deliberately model a privileged backend with BYPASSRLS and write grants.
 // These extra grants are a fixture, not a proposed production change.
 await db.exec(`grant select,insert,update,delete on ${tables.join(',')} to service_role`);
 return db;
}
async function allRows(db){const s={core:await snapshot(db)};for(const table of tables)s[table]=(await db.query(`select to_jsonb(t) r from ${table} t order by to_jsonb(t)::text`)).rows;return s;}
function crossInserts(){return [
 ['floor reservation',`insert into v2_floor_seatings(restaurant_id,reservation_id,duration_minutes,source_date,source_time,source_guests) values('${rid}','${id(202)}',120,'2030-01-01','13:00',4)`],
 ['floor quote',`insert into v2_floor_quote_plans(restaurant_id,quote_id,selection) values('${rid}','${id(102)}','{}')`],
 ['event quote',`insert into v2_event_tasks(id,restaurant_id,quote_id,title) values('${id(301)}','${rid}','${id(102)}','Cross quote')`],
 ['event reservation',`insert into v2_event_tasks(id,restaurant_id,reservation_id,title) values('${id(302)}','${rid}','${id(202)}','Cross reservation')`],
 ['inbox quote',`insert into v2_public_requests(id,restaurant_id,quote_id,name,phone,email,event_date,event_time,guests,menu,preference) values('${id(401)}','${rid}','${id(102)}','Synthetic','15555551234','test@example.test','2030-01-01','13:00',4,'Menu','email')`]
 ];}
async function rejected(db,statement,code='23514'){await assert.rejects(db.exec(statement),e=>e.code===code,statement);}

test('73 reproduces privileged reference gaps, preserves every existing row, installs twice, and reports counts only',async()=>{const db=await setup();try{
 await db.exec('set role service_role');for(const [,statement] of crossInserts())await db.exec(statement);await db.exec('reset role');
 const before=await allRows(db),prior=(await db.query("select proname,pg_get_functiondef(oid) definition,proacl::text from pg_proc where proname like 'v2_%' order by proname,oid")).rows;
 const report=await db.exec(fs.readFileSync(path.join(root,'scripts/preflight_referencias_2026-11-28.sql'),'utf8'));
 const counts=report.find(x=>x.rows?.length===5);assert.ok(counts);assert.deepEqual(counts.rows.map(x=>Number(x.referencias_inconsistentes)),[1,1,1,1,1]);
 await db.exec(sql);await db.exec(sql);assert.deepEqual(await allRows(db),before);
 assert.deepEqual((await db.query("select proname,pg_get_functiondef(oid) definition,proacl::text from pg_proc where proname like 'v2_%' and proname<>'v2_guard_private_tenant_reference' order by proname,oid")).rows,prior);
 await db.exec('set role service_role');await rejected(db,"update v2_event_tasks set title='Still invalid'");await db.exec('reset role');assert.deepEqual(await allRows(db),before);
 }finally{await db.close();}});

test('73 blocks five cross-tenant references and tenant/identity moves, retains table ACLs, and rolls back batches',async t=>{const db=await setup();try{
 await db.exec(sql);const before=await allRows(db);
 await t.test('privileged invalid inserts cannot bypass the reference guards',async()=>{await db.exec('set role service_role');for(const [,statement]of crossInserts())await rejected(db,statement);await db.exec('reset role');assert.deepEqual(await allRows(db),before);});
 await t.test('valid same-tenant writes work; immutable tenant/identity and foreign parent changes fail',async()=>{
 await db.exec(`set role service_role;insert into v2_floor_seatings(restaurant_id,reservation_id,duration_minutes,source_date,source_time,source_guests) values('${rid}','${id(201)}',120,'2030-01-01','13:00',4);insert into v2_floor_quote_plans(restaurant_id,quote_id,selection) values('${rid}','${id(101)}','{}');insert into v2_event_tasks(id,restaurant_id,quote_id,title) values('${id(311)}','${rid}','${id(101)}','Valid');`);
 await db.exec(`update v2_event_tasks set title='Valid change' where id='${id(311)}'`);
 for(const table of tables.slice(0,3))await rejected(db,`update ${table} set restaurant_id='${other}'`);
 await rejected(db,`update v2_floor_seatings set reservation_id='${id(202)}'`);
 await rejected(db,`update v2_floor_quote_plans set quote_id='${id(102)}'`);
 await rejected(db,`update v2_event_tasks set quote_id='${id(102)}'`);
 await rejected(db,`update v2_event_tasks set id='${id(312)}'`);
 await db.exec('reset role');
 });
 await t.test('one invalid row aborts the entire multi-row statement and explicit transaction',async()=>{
 const stable=await allRows(db);await db.exec('set role service_role');
 await rejected(db,`insert into v2_event_tasks(id,restaurant_id,quote_id,title) values('${id(320)}','${rid}','${id(101)}','Good'),('${id(321)}','${rid}','${id(102)}','Bad')`);
 await assert.rejects(db.exec(`begin;insert into v2_event_tasks(id,restaurant_id,quote_id,title) values('${id(320)}','${rid}','${id(101)}','Good');insert into v2_event_tasks(id,restaurant_id,quote_id,title) values('${id(321)}','${rid}','${id(102)}','Bad');commit;`),e=>e.code==='23514');
 await db.exec('rollback;reset role');assert.deepEqual(await allRows(db),stable);
 });
 await t.test('ordinary authenticated and anonymous clients still cannot access private tables or trigger function',async()=>{
 for(const role of ['authenticated','anon']){await db.exec(`set role ${role}`);for(const table of tables)await rejected(db,`select * from ${table}`,'42501');await rejected(db,'select v2_guard_private_tenant_reference()','42501');await db.exec('reset role');}
 });
 await t.test('real floor/event/inbox SQL functions keep valid same-tenant operations working',async()=>{
 const s=await save(db,501,payload({event_date:'2030-10-10'}),floor(['t1']));assert.ok(s);
 const q=await quote(db,null,floor(['t2']),payload({event_date:'2030-10-10'}));assert.ok(q.id);
 const task=await rpc(db,'v2_event_save_task',[rid,'quote',q.id,id(503),0,{title:'Preparar evento'}]);assert.equal(task.restaurant_id,rid);
 const page={name:'Synthetic Restaurant',channels:['email'],email:'events@example.test',menus:[{name:'Menu'}],areas:[],pdfs:[],quotes:true};
 await rpc(db,'v2_public_save',[rid,'synthetic-test',page,true,0]);
 await rpc(db,'v2_public_submit',['synthetic-test',id(504),{name:'Synthetic',phone:'15555551234',email:'test@example.test',event_date:'2030-10-11',event_time:'13:00',guests:4,menu:'Menu',preference:'email'}]);
 const converted=await rpc(db,'v2_public_quote',[rid,id(504),payload({event_date:'2030-10-11'}),[{name:'Menu',quantity:4}],floor([])]);assert.ok(converted.id);
 await db.exec('set role service_role');await rejected(db,`update v2_public_requests set restaurant_id='${other}'`);await rejected(db,`update v2_public_requests set quote_id='${id(102)}'`);await rejected(db,`update v2_public_requests set id='${id(505)}'`);await db.exec('reset role');
 });
 }finally{await db.close();}});

test('73 prerequisites fail atomically when historical parent identity protection is absent',async()=>{const db=await setup({guard:false});try{
 const before=await allRows(db);await assert.rejects(db.exec(sql),/Falta la protección de identidad/);await db.exec('rollback');assert.deepEqual(await allRows(db),before);
 assert.equal((await db.query("select to_regprocedure('public.v2_guard_private_tenant_reference()') f")).rows[0].f,null);
 assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname='v2_private_tenant_reference'")).rows[0].n,0);
 }finally{await db.close();}});


test('catalog diagnostic is read-only, complete for installed v2 functions, and preserves rows',async()=>{const db=await setup();try{
 await db.exec(sql);await db.exec("create view extra_public_view with(security_invoker=true) as select id from v2_quotes;create function extra_public_rpc() returns integer language sql as $$select 1$$;");const before=await allRows(db);const result=await db.exec(fs.readFileSync(path.join(root,'scripts/diagnostico_aislamiento_capacidad_2026-11-28.sql'),'utf8'));
 const data=result.find(x=>x.rows?.[0]?.diagnostico).rows[0].diagnostico;assert.equal(data.database.transaction_read_only,'on');assert.equal(data.all_function_definitions.length,data.functions.length);assert.ok(data.all_function_definitions.some(x=>x.name==='v2_guard_private_tenant_reference'));assert.ok(data.functions.every(x=>'acl' in x&&'owner' in x));assert.ok(data.public_relations.some(x=>x.name==='extra_public_view'&&x.options.includes('security_invoker=true')&&x.definition));assert.ok(data.other_public_functions.some(x=>x.name==='extra_public_rpc'&&x.definition&&!x.extension_owned));assert.deepEqual(await allRows(db),before);
 }finally{await db.close();}});
