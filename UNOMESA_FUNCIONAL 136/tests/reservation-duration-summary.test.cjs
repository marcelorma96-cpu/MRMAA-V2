const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {setup,a,b}=require('./helpers/event-area-database.cjs');
const {rpc,save,rid,id,floor,payload}=require('./helpers/floor-database.cjs');
const load=name=>require('tsx/cjs/api').require('../lib/'+name+'.ts',__filename);
const {floorDefaultDuration}=load('restaurant-map');
const {readReservationSummary}=load('reservation-summary');
const {reservationDurationText,readLegacyReservationDurations}=load('reservation-duration');

test('a 560-minute booking is local, and changing the default affects only later bookings', async()=>{
 const db=await setup(),day='2026-09-30';
 const readDay=()=>rpc(db,'v2_floor_read',[rid,day]);
 async function make(n,area,minutes){
  const form=await rpc(db,'v2_floor_form',[rid,null,null]),dayData=await readDay();
  const duration=minutes??form.selection.duration_minutes??floorDefaultDuration(dayData.layout);
  await save(db,n,payload({event_time:n===3?'23:00':'10:00',area_ids:[area]}),floor([],{...form.selection,event_area_ids:[area],duration_minutes:duration}));
 }
 try{
  await make(1,a,560);await make(2,b);
  assert.equal(floorDefaultDuration((await readDay()).layout),180);
  const plan=await readDay();await rpc(db,'v2_floor_save_layout',[rid,plan.revision,{...plan.layout,defaultDurationMinutes:240}]);
  await make(3,b);
  for(const [n,minutes] of [[1,560],[2,180],[3,240]]){
   assert.equal((await rpc(db,'v2_floor_form',[rid,id(n),null])).selection.duration_minutes,minutes);
   assert.equal((await db.query('select area_duration_minutes from v2_reservations where id=$1',[id(n)])).rows[0].area_duration_minutes,minutes);
  }
  assert.equal(reservationDurationText(560),'9 h 20 min');assert.equal(reservationDurationText(180),'3 h');assert.equal(reservationDurationText(null),'');
 }finally{await db.close()}
});

test('daily map totals use list rules across tables, areas, cancellations and dates',async()=>{
 const db=await setup(),day='2026-09-30';
 try{
  await db.exec("create function v2_reservation_summary(uuid,text,date,date,date,text) returns table(reservations bigint,people numeric,deposits numeric) language sql as $$select 0::bigint,0::numeric,0::numeric$$;");
  await db.exec(fs.readFileSync('63_BUSQUEDA_RESERVACIONES.sql','utf8'));
  await save(db,1,payload({area_ids:[a,b],guests:7,deposit:105.25}),floor([],{plan_revision:2,event_area_ids:[a,b]}));
  await save(db,2,payload({area_ids:[],guests:4,deposit:20}),floor([],{plan_revision:2}));
  await save(db,3,payload({area_ids:[],status:'cancelada',guests:12,deposit:10}),floor([],{plan_revision:2}));
  await save(db,4,payload({event_date:'2026-10-01',area_ids:[],guests:3,deposit:400}),floor([],{plan_revision:2}));
  const client={rpc(name,f){return{abortSignal:async()=>({data:(await db.query('select * from '+name+'($1,$2,$3,$4,$5,$6)',[f.p_restaurant_id,f.p_mode,f.p_date,f.p_from,f.p_to,JSON.stringify(f.p_search)])).rows})}}};
  const read=date=>readReservationSummary(client,{p_restaurant_id:rid,p_mode:'single',p_date:date,p_from:null,p_to:null,p_search:{}},new AbortController().signal);
  assert.deepEqual(await read(day),{reservations:3,people:11,deposits:135.25});
  assert.deepEqual(await read('2026-10-01'),{reservations:1,people:3,deposits:400});
  assert.deepEqual(await read('2026-10-02'),{reservations:0,people:0,deposits:0});
 }finally{await db.close()}
});

test('legacy rows with a duration only on the seating share bounded date reads',async()=>{
 const requested=[{id:'a',event_date:'2026-12-01'},{id:'b',event_date:'2026-12-02'},{id:'c',event_date:'2026-12-10'}],calls=[];
 const seats=[['a',560],['b',180],['unrelated',999]].map(([reservation_id,duration_minutes])=>({reservation_id,duration_minutes}));
 const client={rpc(name,args){assert.equal(name,'v2_floor_read');assert.equal(args.p_restaurant_id,rid);calls.push(args.p_date);return {abortSignal:async()=>({data:{seatings:args.p_date==='2026-12-01'?seats:[]}})}}};
 assert.deepEqual(await readLegacyReservationDurations(client,rid,requested,new AbortController().signal),{a:560,b:180});
 assert.deepEqual(calls,['2026-12-01','2026-12-10']);
});
