const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function load(name){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'lib',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:id=>load(id.replace('./','')),Date,Set,Map,Number,JSON});return module.exports;}
const {syncCatalogAreas,floorWithCatalog}=load('floor-area-sync'),{areaPlacement}=load('restaurant-map');
const {database,rpc,save,quote,snapshot,rid,id,layout,floor,payload}=require('./helpers/floor-database.cjs');
const plain=value=>JSON.parse(JSON.stringify(value));
test('configured areas remain available without placement, reuse legacy identity and preserve every existing placement and record',()=>{
 const data=load('floor-plan').demoFloor('2026-09-30');data.layout.areas[1].placement={x:53,y:5,width:41,height:60};
 const before=JSON.stringify(data),placements=plain(data.layout.areas.map(a=>areaPlacement(data.layout,a)));
 const catalog=[{id:id(1),name:'Salón principal'},{id:id(2),name:'Terraza'},{id:id(3),name:'Privado'}];
 const next=floorWithCatalog(data,catalog);assert.equal(JSON.stringify(data),before);assert.equal(next.layout.tables,data.layout.tables);assert.equal(next.reservations,data.reservations);assert.deepEqual(plain(next.seatings.filter(s=>!s.inferred_from_area)),plain(data.seatings));assert(next.seatings.filter(s=>s.inferred_from_area).every(s=>s.whole_area_id));assert.equal(next.revision,data.revision);
 assert.equal(next.layout.areas.length,3);assert.equal(next.layout.areas[0].id,'salon');assert.equal(next.layout.areas[0].eventAreaId,id(1));
 assert.deepEqual(plain(next.layout.areas.slice(0,2).map(a=>areaPlacement(next.layout,a))),placements);
 const empty=next.layout.areas.find(a=>a.eventAreaId===id(3));assert.equal(next.layout.tables.filter(t=>t.areaId===empty.id).length,0);assert.equal(empty.placement,undefined);
 assert.equal(syncCatalogAreas(next.layout,catalog),next.layout);assert.deepEqual(plain(syncCatalogAreas(data.layout,catalog)),plain(next.layout));
 const later=syncCatalogAreas(next.layout,[...catalog,{id:id(4),name:'Área futura'}]);
 assert.equal(later.areas.find(a=>a.id===empty.id).placement,undefined);
 assert.equal(later.areas.find(a=>a.eventAreaId===id(4)).placement,undefined);
 assert.deepEqual(plain(later.areas.slice(0,2).map(a=>areaPlacement(later,a))),placements);
});
test('empty plans, linked renames and archived catalog entries preserve shared identities without inventing tables',()=>{
 const catalog=[{id:id(1),name:'Salón'},{id:id(2),name:'Jardín'}],empty={areas:[],tables:[],defaultDurationMinutes:120};
 const next=syncCatalogAreas(empty,catalog);assert.equal(next.areas.length,2);assert.equal(next.tables,empty.tables);assert.equal(next.defaultDurationMinutes,120);
 const rename=syncCatalogAreas(next,[{...catalog[0],name:'Salón principal'},catalog[1]]);assert.equal(rename.areas[0].id,next.areas[0].id);assert.equal(rename.areas[0].name,'Salón principal');assert.equal(rename.areas[0].placement,undefined);
 const archived=syncCatalogAreas(rename,[catalog[1]]);assert.equal(archived.areas.length,2);assert.equal(archived.areas[0].id,next.areas[0].id);
 const crowded=syncCatalogAreas(empty,Array.from({length:21},(_,n)=>({id:id(n),name:'Área '+n})));assert.equal(crowded.areas.length,21);assert.equal(crowded.tables.length,0);
});
test('saving a synced layout with existing SQL preserves reservations, quotes, customers and assignments',async()=>{
 const db=await database();try{
  await save(db,10);await quote(db,null,floor(['t2']),payload({event_time:'17:00'}));
  const before=await snapshot(db),data=await rpc(db,'v2_floor_read',[rid,'2026-09-30']);
  const catalog=[{id:id(30),name:'Salón'},{id:id(31),name:'Privado'}],next=syncCatalogAreas(data.layout,catalog);
  await rpc(db,'v2_floor_save_layout',[rid,data.revision,next]);assert.deepEqual(await snapshot(db),before);
  const saved=await rpc(db,'v2_floor_read',[rid,'2026-09-30']);assert.equal(saved.layout.areas.length,2);assert.equal(saved.layout.tables.length,data.layout.tables.length);assert.deepEqual(saved.layout.tables,data.layout.tables);assert.equal(saved.layout.areas.find(a=>a.eventAreaId===id(31)).placement,undefined);
  assert.equal(syncCatalogAreas(saved.layout,catalog),saved.layout);
 }finally{await db.close()}
});

test('catalog renames retain legacy whole-room occupancy before and after saving the displayed layout',async()=>{
 const f=load('floor-plan'),data=f.demoFloor('2026-09-30');data.layout.areas[0].eventAreaId=id(30);data.reservations=[{...data.reservations[0],id:id(42),area:'Salón principal',event_time:'18:00'}];data.seatings=[];
 const before=JSON.stringify(data),catalog=[{id:id(30),name:'Salón azul'}],next=floorWithCatalog(data,catalog);
 assert.equal(next.seatings[0].whole_area_id,'salon');assert.equal(next.seatings[0].inferred_from_area,true);assert.equal(next.layout.areas[0].name,'Salón azul');assert.equal(JSON.stringify(data),before);
 const saved={...data,layout:plain(next.layout)};assert.equal(floorWithCatalog(saved,catalog).seatings[0].whole_area_id,'salon');assert.equal(saved.reservations[0].area,'Salón principal');
 const twice=floorWithCatalog(saved,[{id:id(30),name:'Salón verde'}]);assert.equal(twice.seatings[0].whole_area_id,'salon');assert.deepEqual(plain(twice.layout.areas[0].previousNames),['Salón principal','Salón azul']);
 const db=await database();try{await save(db,44);const snapshotBefore=await snapshot(db);await rpc(db,'v2_floor_save_layout',[rid,1,{...layout,areas:[{...layout.areas[0],name:'Nuevo salón',previousNames:['Salón']}]}]);assert.deepEqual(await snapshot(db),snapshotBefore);assert.deepEqual((await rpc(db,'v2_floor_read',[rid,'2026-09-30'])).layout.areas[0].previousNames,['Salón']);}finally{await db.close()}
});
