require('tsx/cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {copyScheduleCells,planSchedulePaste}=require('../lib/schedule-clipboard.ts');
const {cellKey}=require('../lib/schedule-grid.ts');
const people=[{id:'a',area_id:'bar',active:true},{id:'b',area_id:'bar',active:true},{id:'c',area_id:'kitchen',active:true}];
const ids=people.map(p=>p.id),days=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));
const shifts=[{id:'shared',active:true,schedule_area_ids:[]},{id:'bar',active:true,schedule_area_ids:['bar']}];
const row=(employee_id,date,note='original')=>({id:`${employee_id}-${date}`,employee_id,work_date:days[date-1],area_id:people.find(p=>p.id===employee_id).area_id,entry_type:'work',shift_id:'shared',break_start:'12:00',break_end:'13:00',color:'#ccfbf1',notes:note});
const pick=(employee_id,date,expected=null)=>({employee_id,work_date:days[date-1],expected});
const plan=(clipboard,targets,rows=[],options={})=>{let n=0;return planSchedulePaste(clipboard,targets,options.people||people,options.days||days,new Map(rows.map(r=>[cellKey(r),r])),options.shifts||shifts,()=>`new-${++n}`)};

test('copy is immutable, visual order replaces click order, and blank gaps are preserved',()=>{
 const first=row('a',1),last=row('a',3,'last'),third=row('b',2,'lower');
 first.restaurant_id='private-tenant';first.created_at='metadata';
 const clip=copyScheduleCells([pick('b',2,third),pick('a',3,last),pick('a',2),pick('a',1,first)],ids);
 assert.deepEqual(clip.entries.map(e=>[e.rowOffset,e.dayOffset,e.row.notes]),[[0,0,'original'],[0,2,'last'],[1,1,'lower']]);
 first.notes='live source update';assert.equal(clip.entries[0].row.notes,'original');
 assert.ok(!('restaurant_id' in clip.entries[0].row));assert.ok(!('created_at' in clip.entries[0].row));
 const result=plan(clip,[pick('b',10)]);
 assert.deepEqual(result.changes.map(c=>[c.after.employee_id,c.after.work_date]),[['b',days[9]],['b',days[11]],['c',days[10]]]);
 assert.equal(result.created,3);assert.equal(result.replaced,0);
 assert.equal(first.notes,'live source update');
});

test('single copied cell fills several empty and occupied destinations and preserves destination IDs',()=>{
 const source=row('a',1,'source note'),occupied=row('b',5,'replace me');
 const clip=copyScheduleCells([pick('a',1,source)],ids),snapshot=JSON.stringify([source,occupied]);
 const result=plan(clip,[pick('c',7),pick('b',5,occupied)], [occupied]);
 assert.equal(result.created,1);assert.equal(result.replaced,1);assert.equal(result.changes[0].after.id,occupied.id);
 assert.equal(result.changes[0].before.notes,'replace me');assert.equal(result.changes[0].after.notes,'source note');
 assert.equal(result.changes[1].after.area_id,'kitchen');assert.equal(result.changes[1].after.id,'new-1');
 assert.equal(JSON.stringify([source,occupied]),snapshot,'planning never mutates source or destination data');
 assert.equal(result.changes[1].after.break_start,'12:00:00');assert.equal(result.changes[1].after.color,'#ccfbf1');
});

test('equal-sized destination selection uses visual order and changes exact pairs, not a Cartesian product',()=>{
 const clip=copyScheduleCells([pick('a',3,row('a',3,'second')),pick('a',1,row('a',1,'first'))],ids);
 const result=plan(clip,[pick('c',12),pick('b',9)]);
 assert.deepEqual(result.changes.map(c=>[c.after.employee_id,c.after.work_date,c.after.notes]),[['b',days[8],'first'],['c',days[11],'second']]);
 assert.deepEqual(plan(clip,[pick('a',9),pick('b',9),pick('c',9)]),{error:'count'});
});

test('overlapping paste uses copied values and only modifies reviewed destinations',()=>{
 const first=row('a',1,'first'),second=row('a',2,'second');
 const clip=copyScheduleCells([pick('a',1,first),pick('a',2,second)],ids);
 const result=plan(clip,[pick('a',2,second)],[first,second]);
 assert.equal(result.changes.length,2);
 assert.equal(result.changes[0].before.id,second.id);assert.equal(result.changes[0].after.id,second.id);assert.equal(result.changes[0].after.notes,'first');
 assert.equal(result.changes[1].after.notes,'second');assert.equal(result.changes[1].after.work_date,days[2]);
 assert.ok(!result.changes.some(c=>c.after.work_date===days[0]));
});

test('identical assignments are noops, including normalized time and nullable values',()=>{
 const source=row('a',1),target={...row('b',4),break_start:'12:00:00',break_end:'13:00:00'};
 const result=plan(copyScheduleCells([pick('a',1,source)],ids),[pick('b',4,target)]);
 assert.deepEqual(result,{changes:[],created:0,replaced:0,unchanged:1});
});

test('copied blocks survive month/year transitions with civil-day offsets',()=>{
 const clip=copyScheduleCells([pick('a',1,row('a',1)),pick('a',3,row('a',3))],ids);
 const january=Array.from({length:31},(_,i)=>'2027-01-'+String(i+1).padStart(2,'0'));
 const result=plan(clip,[{employee_id:'b',work_date:'2027-01-08',expected:null}],[],{days:january});
 assert.deepEqual(result.changes.map(c=>c.after.work_date),['2027-01-08','2027-01-10']);
});

test('block edges never silently truncate into missing rows or unloaded dates',()=>{
 const clip=copyScheduleCells([pick('a',1,row('a',1)),pick('b',3,row('b',3))],ids);
 assert.deepEqual(plan(clip,[pick('c',1)]),{error:'bounds'});
 assert.deepEqual(plan(clip,[pick('a',30)]),{error:'bounds'});
 const boundary=plan(clip,[pick('b',28)]);assert.equal(boundary.changes.length,2);
});

test('invalid selections, duplicates, mismatched snapshots and over-limit inputs are rejected',()=>{
 assert.deepEqual(copyScheduleCells([pick('a',1)],ids),{error:'empty'});
 const source=pick('a',1,row('a',1)),clip=copyScheduleCells([source],ids);
 assert.deepEqual(copyScheduleCells([source,source],ids),{error:'bounds'});
 assert.deepEqual(copyScheduleCells([{...source,employee_id:'other'}],ids),{error:'invalid'});
 assert.deepEqual(copyScheduleCells([{...source,work_date:'2026-02-30'}],ids),{error:'invalid'});
 assert.deepEqual(plan(clip,[pick('b',1),pick('b',1)]),{error:'bounds'});
 assert.deepEqual(plan(clip,[pick('b',1,row('b',2))]),{error:'bounds'});
 assert.deepEqual(plan(clip,[{employee_id:'b',work_date:'2026-02-30',expected:null}]),{error:'bounds'});
 const huge=Array.from({length:501},(_,i)=>({...source,employee_id:String(i)}));
 assert.deepEqual(copyScheduleCells(huge,huge.map(p=>p.employee_id)),{error:'bounds'});
});

test('inactive employees, removed shifts, unclassified shifts and incompatible areas block the whole paste',()=>{
 const clip=copyScheduleCells([pick('a',1,{...row('a',1),shift_id:'bar'})],ids);
 assert.deepEqual(plan(clip,[pick('c',2)]),{error:'shift'});
 assert.deepEqual(plan(clip,[pick('b',2)],[],{people:people.map(p=>p.id==='b'?{...p,active:false}:p)}),{error:'employee'});
 assert.deepEqual(plan(clip,[pick('b',2)],[],{shifts:[]}),{error:'shift'});
 assert.deepEqual(plan(clip,[pick('b',2)],[],{shifts:[{id:'bar',active:true}]}),{error:'shift'});
 assert.deepEqual(plan(clip,[pick('b',2)],[],{shifts:[{id:'bar',active:false,schedule_area_ids:[]}]}),{error:'shift'});
});

test('explicit rest, leave and vacation copies clear work-only fields and preserve notes/color',()=>{
 for(const type of ['rest','permission','vacation']){
  const clip=copyScheduleCells([pick('a',1,{...row('a',1,type),entry_type:type})],ids);
  const target=row('b',5);const result=plan(clip,[pick('b',5,target)]);
  const after=result.changes[0].after;
  assert.equal(after.entry_type,type);assert.equal(after.shift_id,null);assert.equal(after.break_start,null);assert.equal(after.break_end,null);
  assert.equal(after.notes,type);assert.equal(after.color,'#ccfbf1');assert.equal(result.changes[0].before.shift_id,'shared');
 }
});

test('selected destination snapshots survive live refresh for server concurrency checks',()=>{
 const old=row('b',5,'reviewed'),fresh={...old,notes:'new edit by coworker'};
 const clip=copyScheduleCells([pick('a',1,row('a',1,'copied'))],ids);
 const result=plan(clip,[pick('b',5,old)],[fresh]);
 assert.equal(result.changes[0].before.notes,'reviewed');
 fresh.notes='another edit';assert.equal(result.changes[0].before.notes,'reviewed');
});
