const fs=require('node:fs'),{performance}=require('node:perf_hooks');
const path=require('node:path'), {createRequire}=require('node:module');
const source=process.env.UNOMESA_SOURCE || path.resolve(__dirname,'../..');
const {PGlite}=createRequire(path.join(source,'package.json'))('@electric-sql/pglite');
const OUT=process.env.BENCHMARK_OUTPUT || path.join(__dirname,'benchmark-result.json');
const result={kind:'synthetic PostgreSQL WASM benchmark, not deployed UnoMesa certification',started:new Date().toISOString(),tenants:1001,baseTenants:1000,baseRows:1000000,hotTenantRows:100000,rows:1100000,measurements:[]};
(async()=>{const db=new PGlite();try{
 await db.exec(`create table reservations(id uuid primary key,restaurant_id uuid not null,client_id uuid,client_name text,phone text,event_date date,event_time time,area text,guests integer,menu text,subtotal numeric,discount_pct numeric,tip_pct numeric,total numeric,deposit numeric,payment_method text,balance numeric,notes text,status text,deleted_at timestamptz);
 create function tenant(n integer) returns uuid immutable language sql as $$select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;`);
 const started=performance.now();
 for(let offset=0;offset<1000000;offset+=100000){
  await db.exec(`insert into reservations select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,tenant(1+(n-1)/1000),null,'Cliente sintético '||n,'+50255551234',date '2026-01-01'+((n-1)%365)::int,time '11:00'+((n-1)%36)*interval '15min','Salón principal',2+(n%10)::int,'Menú de evento',1000,0,10,1100,200,'transferencia',900,repeat('Nota de prueba. ',6),'confirmada',null from generate_series(${offset+1},${offset+100000}) n;`);
  console.log('seeded',offset+100000);
 }
 await db.exec(`insert into reservations select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,tenant(1001),null,'Cliente intensivo '||n,'+50255554321',date '2026-01-01'+((n-1)%365)::int,time '11:00'+((n-1)%36)*interval '15min','Salón principal',2+(n%10)::int,'Menú de evento',1000,0,10,1100,200,'transferencia',900,repeat('Nota de prueba. ',6),'confirmada',null from generate_series(1,100000) n; analyze reservations;`);
 result.seedMs=Math.round(performance.now()-started);
 const cases={
  tenant_day:`select id,client_name,event_date,event_time,guests,total,deposit from reservations where restaurant_id=tenant(650) and deleted_at is null and event_date=date '2026-11-28' order by event_date,event_time,id limit 50`,
  hot_tenant_first_page:`select id,client_name,event_date,event_time,guests,total,deposit from reservations where restaurant_id=tenant(1001) and deleted_at is null order by event_date,event_time,id limit 50`,
  hot_tenant_deep_offset:`select id,client_name,event_date,event_time,guests,total,deposit from reservations where restaurant_id=tenant(1001) and deleted_at is null order by event_date,event_time,id offset 90000 limit 50`,
  hot_tenant_year_summary:`select count(*),sum(guests),sum(deposit) from reservations where restaurant_id=tenant(1001) and deleted_at is null and event_date between date '2026-01-01' and date '2026-12-31'`,
  hot_tenant_search:`select count(*) from reservations where restaurant_id=tenant(1001) and deleted_at is null and (client_name ilike '%999%' or phone ilike '%999%' or notes ilike '%999%')`
 };
 async function measure(stage,name,sql){await db.query(sql);const ms=[];for(let i=0;i<7;i++){const at=performance.now();await db.query(sql);ms.push(performance.now()-at)}ms.sort((a,b)=>a-b);const plan=(await db.query('explain (analyze,buffers,format json) '+sql)).rows[0]['QUERY PLAN'][0];result.measurements.push({stage,name,medianMs:+ms[3].toFixed(2),maxOfSevenRunsMs:+ms[6].toFixed(2),executionMs:plan['Execution Time'],plan:plan.Plan});console.log(stage,name,ms[3].toFixed(2)+'ms');}
 result.sizeBefore=(await db.query(`select pg_relation_size('reservations') as heap,pg_indexes_size('reservations') as indexes,pg_total_relation_size('reservations') as total,avg(pg_column_size(r)) as avg_heap_row,avg(octet_length(to_jsonb(r)::text)) as avg_json_row from (select * from reservations limit 10000) r`)).rows[0];
 for(const [name,sql] of Object.entries(cases))await measure('primary_key_only',name,sql);
 await db.exec(`create index reservations_tenant_date_time_id on reservations(restaurant_id,event_date,event_time,id) where deleted_at is null; analyze reservations;`);
 const cursor=(await db.query(`select event_date::text,event_time::text,id::text from reservations where restaurant_id=tenant(1001) and deleted_at is null order by event_date,event_time,id offset 89999 limit 1`)).rows[0];
 cases.hot_tenant_keyset=`select id,client_name,event_date,event_time,guests,total,deposit from reservations where restaurant_id=tenant(1001) and deleted_at is null and (event_date,event_time,id)>('${cursor.event_date}'::date,'${cursor.event_time}'::time,'${cursor.id}'::uuid) order by event_date,event_time,id limit 50`;
 for(const [name,sql] of Object.entries(cases))await measure('with_tenant_date_index',name,sql);
 result.sizeAfter=(await db.query(`select pg_relation_size('reservations') as heap,pg_indexes_size('reservations') as indexes,pg_total_relation_size('reservations') as total`)).rows[0];
 result.version=(await db.query('select version()')).rows[0].version;result.completed=new Date().toISOString();result.rssAtCompletionBytes=process.memoryUsage().rss;fs.writeFileSync(OUT,JSON.stringify(result,null,2));console.log('saved',OUT);
 }finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
