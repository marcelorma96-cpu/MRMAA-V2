const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
require('tsx/cjs');
const {setupRoom, floorSetupChanges, addFloorTables, batchNames}=require('../lib/floor-setup.ts');
const {areaPlacement}=require('../lib/restaurant-map.ts');
const {setup, a, b}=require('./helpers/event-area-database.cjs');
const {rpc,rid,id,other,save,payload,floor}=require('./helpers/floor-database.cjs');
const blank={areas:[],tables:[]};
const basic={areaId:'',name:'  Terraza  ',quantity:6,seats:4,shape:'round',levelId:'level-1'};
const migration=fs.readFileSync('99_CONFIGURAR_MAPA.sql','utf8');
test('New floor, second level, unique table labels, renaming and additions preserve existing tables',()=>{
 const {areaId,layout}=setupRoom(blank,basic);
 assert.equal(layout.areas[0].name,'Terraza');
 assert.equal(layout.tables.length,6);
 assert.equal(layout.tables.reduce((sum,t)=>sum+t.seats,0),24);
 assert.ok(layout.tables.every(t=>t.shape==='round'&&t.areaId===areaId&&t.x>=8&&t.x<=92&&t.y>=10&&t.y<=90));
 assert.equal(new Set(layout.tables.map(t=>[t.x,t.y].join(','))).size,6);
 assert.equal(blank.tables.length,0);
 const before=structuredClone(layout);
 const next=setupRoom(layout,{...basic,areaId,name:'Jardín',quantity:2,prefix:'Patio',seats:2,shape:'rectangle'}).layout;
 assert.deepEqual(layout,before);
 assert.deepEqual(next.tables.slice(0,6),layout.tables);
 assert.deepEqual(next.tables.slice(-2).map(t=>t.name),['Patio1','Patio2']);
 assert.deepEqual(batchNames([{name:'T1'},{name:'M3'}],2),['M2','M4']);
 const third=setupRoom(next,{...basic,name:'Salón',newLevel:'Planta alta',quantity:3}).layout;
 assert.equal(third.levels.length,2);
 assert.equal(third.areas[1].levelId,third.levels[1].id);
 assert.deepEqual(third.areas[0].placement,areaPlacement(next,next.areas[0]));
 assert.equal(floorSetupChanges(blank,third).changes.length,2);
 assert.equal(floorSetupChanges(third,third).changes.length,0);
 assert.equal(floorSetupChanges(next,setupRoom(next,{...basic,areaId,quantity:0}).layout).layout.areas[0].previousNames[0],'Jardín');
});
test('Invalid names, seat or table counts, duplicate levels and rooms are rejected without altering the draft',()=>{
 const {layout,areaId}=setupRoom(blank,basic);
 for(const patch of [{name:'Térráza'},{name:' '},{name:'Bar',newLevel:'Nivel 1'},{areaId,seats:0},{areaId,seats:101},{areaId,quantity:-1},{areaId,quantity:201},{areaId,quantity:1.5}])
  assert.throws(()=>setupRoom(layout,{...basic,...patch}));
 assert.throws(()=>addFloorTables(layout,areaId,{...basic,quantity:190}),/ROOM_FULL/);
 assert.equal(layout.tables.length,6);
 assert.equal(setupRoom(blank,{...basic,quantity:0}).layout.tables.length,0);
});
async function fixture(){
 const db=await setup();
 await db.exec(fs.readFileSync('47_PERMISOS_EDITAR_PLANO.sql','utf8'));
 await db.exec(`
  alter table public.v2_reservation_areas alter column id set default gen_random_uuid(), add column active boolean not null default true;
  create function public.v2_area_key(value text) returns text immutable language sql as $$ select lower(trim(value)) $$;
  create unique index test_area_unique on public.v2_reservation_areas(restaurant_id,public.v2_area_key(name));
  create function public.v2_accessible_restaurants(p_roles text[], p_schedules boolean default false) returns setof uuid language sql as $$
    select '${rid}'::uuid where (public.v2_effective_membership('${rid}')->>'role')=any(p_roles) $$;
  alter table public.v2_reservation_areas enable row level security;
  create policy reservation_areas_insert on public.v2_reservation_areas for insert to authenticated with check(true);
  create policy reservation_areas_update on public.v2_reservation_areas for update to authenticated using(true) with check(true);
  create policy reservation_areas_read on public.v2_reservation_areas for select to authenticated using(restaurant_id='${rid}');
  grant select,insert,update on public.v2_reservation_areas to authenticated;
  update public.v2_reservation_areas set active=false where id='${id(32)}';
 `);
 await db.exec(migration);await db.exec(migration);
 await db.exec('set role authenticated');
 return db;
}
test('PostgreSQL / SQL 99: atomic catalog and layout, both editor roles, stale revision, reactivation, isolation and normal operations',async()=>{
 const db=await fixture();
 try{
  const read=async()=>await rpc(db,'v2_floor_read',[rid,'2026-09-30']);
  const get=async()=> (await db.query('select id,name,active from v2_reservation_areas order by name')).rows;
  const write=async(live,draft,tenant=rid)=>{
   const {layout,changes}=floorSetupChanges(live.layout,draft);
   return rpc(db,'v2_floor_save_setup',[tenant,live.revision,layout,changes]);
  };
  let start=await read();
  const initial=await get();
  assert.equal(start.revision,2);
  const input={...basic,name:'Bar'};
  const first=setupRoom(start.layout,input);
  for(const role of ['gerente','admin','administrador']){
   await db.exec("set test.role='"+role+"'");
   await assert.rejects(write(start,first.layout,other),/FLOOR_ACCESS/);
   await assert.rejects(write({...start,revision:0},first.layout),/FLOOR_STALE/);
   assert.deepEqual(await get(),initial);
  }
  await db.exec("set test.role='gerente'");
  const draft=setupRoom(first.layout,{...basic,name:'Comedor',areaId:'salon',quantity:0}).layout;
  const saved=await write(start,draft);
  assert.equal(saved.revision,3);assert.equal(saved.areas.length,2);
  assert.equal(saved.areas.find(area=>area.name==='Comedor').id,a);
  assert.equal(saved.layout.areas.find(r=>r.id===first.areaId).eventAreaId,saved.areas.find(area=>area.name==='Bar').id);
  assert.equal(saved.layout.areas.find(r=>r.id==='terraza').eventAreaId,b);
  assert.deepEqual(saved.layout.tables.slice(0,2),start.layout.tables);
  const next=await read();assert.deepEqual(next.layout,saved.layout);
  const update=setupRoom(next.layout,{...basic,name:'Comedor 2',areaId:'salon',quantity:0}).layout;
  await db.query('update public.v2_reservation_areas set name=$1 where id=$2',['Cambio concurrente',a]);
  await assert.rejects(write(next,update),/FLOOR_CATALOG_CHANGED/);
  assert.equal((await get()).find(r=>r.id===a).name,'Cambio concurrente');
  const collision=structuredClone(next.layout);collision.areas[1].name='Bar';
  await assert.rejects(write(next,collision),/duplicate key/);
  assert.equal((await get()).find(r=>r.id===b).name,'Terraza');
  await db.exec("set test.role='administrador'");
  const linked=structuredClone(next.layout);
  linked.areas=linked.areas.filter(r=>r.id!=='jardin');
  const garden=setupRoom(linked,{...basic,name:'Jardín',quantity:2});
  const saved2=await write(next,garden.layout);
  assert.equal(saved2.areas[0].id,id(32));
  assert.equal((await get()).find(r=>r.id===id(32)).active,true);
  const state=await read(),old=await get();
  for(const role of ['operacion','lectura','soporte_editor','soporte_lectura']){
   await db.exec("set test.role='"+role+"'");
   assert.equal((await read()).revision,state.revision);
   await assert.rejects(write(state,setupRoom(state.layout,{...basic,name:'Extra'}).layout),/FLOOR_ACCESS/);
   await assert.rejects(rpc(db,'v2_floor_save_layout',[rid,state.revision,state.layout]),/FLOOR_ACCESS/);
   await assert.rejects(db.query('insert into v2_reservation_areas(restaurant_id,name) values($1,$2)',[rid,'Extra']),/row-level security/);
   assert.equal((await db.query("update v2_reservation_areas set name='Otro' where id=$1 returning id",[a])).rows.length,0);
   assert.deepEqual(await get(),old);
  }
  await db.exec("set test.role='operacion'");
  await save(db,211,payload({area:'Terraza',area_id:b}),floor(['t2'],{plan_revision:state.revision}));
  await db.exec("set test.role='gerente'");
  await save(db,212,payload({area:'Terraza',area_id:b,event_time:'18:00'}),floor(['t2'],{plan_revision:state.revision}));
  const final=await read();assert.equal(final.seatings.length,2);
  const edited=setupRoom(final.layout,{...basic,areaId:'terraza',name:'Terraza nueva',quantity:1});
  await write(final,edited.layout);assert.deepEqual((await read()).seatings,final.seatings);
  await db.exec('set role anon');
  await assert.rejects(write(start,first.layout),/permission denied/);
 }finally{await db.close()}
});
test('First-time setup in a fresh local database starts at revision zero and supports a second room in the same save',async()=>{
 const db=await fixture();
 try{
  // Only this isolated PGlite fixture contains the sample records seeded by setup().
  await db.exec("reset role; truncate v2_floor_plans, v2_reservation_areas cascade; set role authenticated; set test.role='administrador'");
  const start=await rpc(db,'v2_floor_read',[rid,'2026-09-30']);
  assert.equal(start.revision,0);
  const first=setupRoom(start.layout,basic);
  const next=setupRoom(first.layout,{...basic,name:'Balcón',quantity:2,newLevel:'Arriba'});
  const {layout,changes}=floorSetupChanges(start.layout,next.layout);
  const saved=await rpc(db,'v2_floor_save_setup',[rid,0,layout,changes]);
  assert.equal(saved.revision,1);
  assert.equal(saved.layout.tables.length,8);
  assert.equal(saved.areas.length,2);
  const again=await rpc(db,'v2_floor_read',[rid,'2026-09-30']);
  assert.deepEqual(again.layout,saved.layout);
  assert.deepEqual((await db.query('select id,name from v2_reservation_areas order by id')).rows,saved.areas.slice().sort((a,b)=>a.id.localeCompare(b.id)));
 }finally{await db.close()}
});
