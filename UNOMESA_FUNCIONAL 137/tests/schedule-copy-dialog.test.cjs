require('tsx/cjs');
const {test}=require('node:test'), assert=require('node:assert/strict');
const {prepareScheduleCopy,scheduleCopyDates}=require('../lib/schedule-copy.ts');
const {scheduleChanges}=require('../lib/schedule-undo.ts');
const row=(patch={})=>({id:'source',employee_id:'alice',work_date:'2026-11-01',area_id:'bar',shift_id:'opening',entry_type:'work',color:'#dcfce7',break_start:'12:00',break_end:'13:00',notes:'Original note',...patch});
const plan=(source,existing=[],options={})=>prepareScheduleCopy(source,existing,['alice'],'2026-11-01','2026-11-07','2026-11-08',options);

test('copy by date defaults to filling only empty cells, preserving all existing schedules',()=>{
 const source=[row(),row({id:'second',work_date:'2026-11-02'}),row({id:'other',employee_id:'bob',work_date:'2026-11-03'})];
 const old=row({id:'destination',work_date:'2026-11-08',notes:'Do not replace'});
 const result=plan(source,[old]);
 assert.equal(result.created,1);assert.equal(result.replaced,0);assert.equal(result.skipped,1);
 assert.equal(result.payload[0].work_date,'2026-11-09');assert.equal(result.payload.length,1);
 assert.deepEqual(result.before,[]);assert.equal(old.notes,'Do not replace');assert.equal(source[0].work_date,'2026-11-01');
});
test('explicit replacement saves reviewed destination snapshots and preserves destination IDs for Undo',()=>{
 const source=[row(),row({id:'second',work_date:'2026-11-02'})];
 const old=row({id:'destination',work_date:'2026-11-08',shift_id:'closing',notes:'Original destination'});
 const result=plan(source,[old],{replaceExisting:true});
 assert.equal(result.created,1);assert.equal(result.replaced,1);assert.equal(result.skipped,0);
 const changes=scheduleChanges(result.payload,result.before,()=> 'created-id');
 assert.equal(changes[0].before.id,'destination');assert.equal(changes[0].after.id,'destination');
 assert.equal(changes[0].before.notes,'Original destination');assert.equal(changes[0].after.notes,'Original note');
 assert.equal(changes[0].after.shift_id,'opening');assert.equal(changes[1].before,null);assert.equal(changes[1].after.id,'created-id');
 old.notes='Updated concurrently';assert.equal(result.before[0].notes,'Original destination','snapshot cannot drift before confirmation');
 assert.equal(source[0].id,'source');
});
test('vacations are never duplicated or replaced even when replacement is enabled; empty source days do not clear destinations',()=>{
 const source=[row(),row({id:'vacation',work_date:'2026-11-02',entry_type:'vacation',shift_id:null}),row({id:'third',work_date:'2026-11-03',entry_type:'rest',shift_id:null})];
 const existing=[row({id:'protected',work_date:'2026-11-08',entry_type:'vacation',shift_id:null}),row({id:'gap',work_date:'2026-11-11'})];
 const result=plan(source,existing,{replaceExisting:true});
 assert.equal(result.vacations,1);assert.equal(result.protectedVacations,1);assert.equal(result.skipped,1);
 assert.deepEqual(result.payload.map(r=>r.work_date),['2026-11-10']);assert.equal(result.payload[0].entry_type,'rest');
 assert.equal(result.payload[0].break_start,null);assert.equal(result.payload[0].break_end,null);
 assert.equal(result.before.length,0);assert.equal(existing[1].work_date,'2026-11-11');
});
test('identical destinations are omitted from preview and do not replace undo history',()=>{
 const existing=row({id:'same',work_date:'2026-11-08',break_start:'12:00:00',break_end:'13:00:00'});
 const result=plan([row()],[existing],{replaceExisting:true});
 assert.equal(result.unchanged,1);assert.equal(result.replaced,0);assert.equal(result.payload.length,0);assert.deepEqual(result.before,[]);
});
test('overlapping source and destination dates use original source snapshots without cascading',()=>{
 const first=row({notes:'Day one'}),second=row({id:'two',work_date:'2026-11-02',notes:'Day two'});
 const result=prepareScheduleCopy([first,second],[second],['alice'],'2026-11-01','2026-11-02','2026-11-02',{replaceExisting:true});
 assert.deepEqual(result.payload.map(r=>[r.work_date,r.notes]),[['2026-11-02','Day one'],['2026-11-03','Day two']]);
 assert.equal(second.notes,'Day two');assert.equal(result.before[0].id,'two');
});
test('copy dates cross month/year boundaries in civil days, validate ranges and bound large actions',()=>{
 assert.deepEqual(scheduleCopyDates('2026-12-28','2027-01-03','2027-01-04'),{days:7,end:'2027-01-10',offset:7*86400000});
 assert.equal(scheduleCopyDates('2024-02-28','2024-03-01','2024-03-10').end,'2024-03-12');
 assert.throws(()=>scheduleCopyDates('2026-02-30','2026-03-01','2026-03-08'),/válido/);
 assert.throws(()=>scheduleCopyDates('2026-01-01','2027-01-02','2027-01-03'),/366/);
 assert.throws(()=>prepareScheduleCopy([],[],[],'2026-11-01','2026-11-01','2026-11-02'),/empleados/);
 assert.throws(()=>prepareScheduleCopy([],[],Array.from({length:501},(_,i)=>String(i)),'2026-11-01','2026-11-10','2026-11-11'),/5000/);
 assert.throws(()=>plan([row(),row({id:'duplicate'})],[],{replaceExisting:true}),/repetidas/);
});
