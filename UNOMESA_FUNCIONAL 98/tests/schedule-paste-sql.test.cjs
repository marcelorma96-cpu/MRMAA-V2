require('tsx/cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const restaurant=id(1),foreign=id(2),actor=id(3),otherActor=id(4),employee=id(10),secondEmployee=id(11),area=id(20),shift=id(30),otherShift=id(31);
const sql=fs.readFileSync(path.join(__dirname,'../72_DESHACER_HORARIOS.sql'),'utf8');
const date=n=>'2026-11-'+String(n).padStart(2,'0');
const row=(n,day,extra={})=>({id:id(n),employee_id:employee,work_date:date(day),area_id:area,shift_id:shift,entry_type:'work',color:null,break_start:null,break_end:null,notes:'Original '+n,...extra});
const {scheduleChanges}=require('../lib/schedule-undo.ts');
const snapshot=r=>Object.fromEntries(['id','employee_id','work_date','area_id','shift_id','entry_type','color','break_start','break_end','notes'].map(key=>[key,r[key]??null]));
async function fixture(){
 const db=await PGlite.create();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function public.v2_effective_membership(uuid) returns jsonb language sql stable as $$select jsonb_build_object('role',current_setting('test.role',true),'status',current_setting('test.status',true))$$;
 create function public.v2_session_alive() returns boolean language sql stable as $$select current_setting('test.session',true)='yes'$$;
 create function public.v2_mfa_session_allowed() returns boolean language sql stable as $$select current_setting('test.mfa',true)='yes'$$;
 create function public.v2_can_read(uuid) returns boolean language sql stable as $$select $1='${restaurant}'::uuid$$;
 create function public.v2_plan_has_schedules(uuid) returns boolean language sql stable as $$select current_setting('test.plan',true)='yes'$$;
 create function public.v2_account_billing(uuid) returns jsonb language sql stable as $$select jsonb_build_object('can_write',current_setting('test.paid',true)='yes')$$;
 create table v2_restaurants(id uuid primary key);
 insert into v2_restaurants values('${restaurant}'),('${foreign}');
 create table v2_areas(id uuid primary key,restaurant_id uuid,active boolean default true);
 create table v2_employees(id uuid primary key,restaurant_id uuid,area_id uuid,active boolean default true);
 create table v2_shifts(id uuid primary key,restaurant_id uuid,active boolean default true,schedule_area_ids uuid[]);
 create table v2_schedules(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references v2_restaurants(id) on delete cascade,employee_id uuid not null references v2_employees(id),work_date date not null,area_id uuid references v2_areas(id),shift_id uuid references v2_shifts(id),entry_type text not null,color text,break_start time,break_end time,notes text,created_at timestamptz not null default '2025-01-01T12:00:00Z',private_metadata text default 'original metadata',unique(restaurant_id,employee_id,work_date));
 grant usage on schema public,auth to authenticated;
 alter table v2_schedules enable row level security;
 insert into v2_areas values('${area}','${restaurant}',true),('${id(21)}','${foreign}',true);
 insert into v2_employees values('${employee}','${restaurant}','${area}',true),('${secondEmployee}','${restaurant}','${area}',true),('${id(12)}','${foreign}','${id(21)}',true);
 insert into v2_shifts values('${shift}','${restaurant}',true,'{${area}}'),('${otherShift}','${restaurant}',true,'{${area}}'),('${id(32)}','${foreign}',true,'{${id(21)}}');
 set test.uid='${actor}';set test.role='gerente';set test.status='activo';set test.session='yes';set test.mfa='yes';set test.plan='yes';set test.paid='yes';`);
 await db.exec(fs.readFileSync(path.join(__dirname,'../70_TURNOS_POR_AREA.sql'),'utf8'));
 const insert=async r=>db.query('insert into v2_schedules(id,restaurant_id,employee_id,work_date,area_id,shift_id,entry_type,color,break_start,break_end,notes) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[r.id,restaurant,r.employee_id,r.work_date,r.area_id,r.shift_id,r.entry_type,r.color,r.break_start,r.break_end,r.notes]);
 const rows=async()=> (await db.query('select to_jsonb(s) as row from v2_schedules s order by id')).rows.map(r=>r.row);
 const rpc=async(name,args)=>{await db.exec('set role authenticated');try{return(await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) as result`,args)).rows[0].result;}finally{await db.exec('reset role')}};
 const apply=(n,changes,label='edit',rid=restaurant)=>rpc('v2_apply_schedule_change',[rid,id(n),JSON.stringify(changes),label]);
 const undo=(n,rid=restaurant)=>rpc('v2_undo_schedule_change',[rid,id(n)]);
 const last=()=>rpc('v2_last_schedule_change',[restaurant]);
 return{db,insert,rows,apply,undo,last};
}


// These are synthetic fixtures in an isolated PostgreSQL engine. They exercise
// the exact payload builder + SQL72 RPC used by reviewed clipboard/date pastes.
const asPayload=(source,employee_id,work_date)=>{
 const {id:unused,...copied}=source;
 return {...copied,employee_id,work_date};
};

test('reviewed paste creates empty destinations and replaces occupied schedules without losing IDs, metadata or Undo',async()=>{
 const {db,insert,rows,apply,undo}=await fixture();
 try {
  await db.exec(sql);
  const sources=[
   row(100,1,{color:'#ccfbf1',break_start:'12:00',break_end:'13:00',notes:'Shift and meal'}),
   row(101,2,{entry_type:'rest',shift_id:null,notes:'Weekly rest'}),
   row(102,3,{entry_type:'permission',shift_id:null,notes:'Approved leave'}),
   row(103,4,{entry_type:'vacation',shift_id:null,notes:'Explicitly copied vacation'}),
  ];
  const existing=[row(110,10,{employee_id:secondEmployee,shift_id:otherShift,notes:'Keep original for Undo'}),row(111,11,{employee_id:secondEmployee}),row(113,13,{employee_id:secondEmployee})];
  for(const r of [...sources,...existing])await insert(r);
  await db.query('update v2_schedules set private_metadata=$1 where id=$2',['Do not replace metadata',existing[0].id]);
  const before=await rows(),sourceBefore=before.filter(r=>sources.some(s=>s.id===r.id));
  let allocated=119;
  const changes=scheduleChanges(sources.map((s,i)=>asPayload(s,secondEmployee,date(10+i))),existing,()=>id(++allocated));
  assert.equal(changes.length,4);
  assert.equal(changes.filter(c=>c.before===null).length,1);
  assert.equal(changes[0].after.id,existing[0].id);
  assert.equal(changes[2].after.id,id(120));
  const result=await apply(200,changes,'copy');assert.equal(result.count,4);assert.equal(result.label,'copy');
  const after=await rows();
  assert.deepEqual(after.filter(r=>sources.some(s=>s.id===r.id)),sourceBefore,'copy never mutates source rows');
  assert.equal(after.find(r=>r.id===existing[0].id).private_metadata,'Do not replace metadata');
  assert.equal(after.find(r=>r.id===existing[0].id).break_start,'12:00:00');
  assert.deepEqual(after.filter(r=>r.employee_id===secondEmployee).sort((a,b)=>a.work_date.localeCompare(b.work_date)).map(r=>r.entry_type),['work','rest','permission','vacation']);
  const receipt=(await db.query('select changes from v2_schedule_change_receipts where id=$1',[id(200)])).rows[0];
  assert.equal(receipt.changes[0].before.private_metadata,'Do not replace metadata');
  await undo(200);assert.deepEqual(await rows(),before,'Undo restores complete replaced rows and removes only the newly pasted row');
 } finally {await db.close()}
});

test('overlapping copy uses immutable source values while retaining destination IDs',async()=>{
 const {db,insert,rows,apply,undo}=await fixture();
 try {
  await db.exec(sql);
  const a=row(100,1,{notes:'A original'}),b=row(101,2,{notes:'B original',shift_id:otherShift});
  await insert(a);await insert(b);const before=await rows();
  // The second source is itself the first destination. Plan the entire paste
  // before persistence so B original is not replaced with the freshly pasted A.
  const changes=scheduleChanges([asPayload(a,employee,date(2)),asPayload(b,employee,date(3))],[a,b],()=>id(102));
  assert.equal(changes[0].after.id,b.id);assert.equal(changes[1].after.notes,'B original');
  await apply(200,changes,'copy');
  const after=await rows();
  assert.equal(after.find(r=>r.id===a.id).notes,'A original');
  assert.equal(after.find(r=>r.id===b.id).notes,'A original');
  assert.equal(after.find(r=>r.id===id(102)).notes,'B original');
  await undo(200);assert.deepEqual(await rows(),before);
 } finally {await db.close()}
});

test('a destination changed after paste preview aborts all replacements and inserts',async()=>{
 const {db,insert,rows,apply}=await fixture();
 try {
  await db.exec(sql);
  const source=row(100,1),occupied=row(101,10,{employee_id:secondEmployee});
  await insert(source);await insert(occupied);
  const changes=scheduleChanges([asPayload(source,secondEmployee,date(10)),asPayload(source,secondEmployee,date(11))],[occupied],()=>id(102));
  await db.query('update v2_schedules set notes=$1 where id=$2',['Another person changed this',occupied.id]);
  const before=await rows();
  await assert.rejects(apply(200,changes,'copy'),{code:'40001'});assert.deepEqual(await rows(),before);
  const current=snapshot(before.find(r=>r.id===occupied.id));
  const reviewedAgain=scheduleChanges([asPayload(source,secondEmployee,date(10)),asPayload(source,secondEmployee,date(11))],[current],()=>id(102));
  await insert(row(103,11,{employee_id:secondEmployee,notes:'Another person filled this'}));
  const later=await rows();
  await assert.rejects(apply(201,reviewedAgain,'copy'),{code:'40001'});assert.deepEqual(await rows(),later);
  assert.equal((await db.query('select count(*) from v2_schedule_change_receipts')).rows[0].count,0);
 } finally {await db.close()}
});

test('paste refuses foreign account rows and references without modifying either account',async()=>{
 const {db,insert,rows,apply}=await fixture();
 try {
  await db.exec(sql);
  const source=row(100,1),occupied=row(101,10,{employee_id:secondEmployee});
  await insert(source);await insert(occupied);
  const foreignRow=row(150,10,{employee_id:id(12),area_id:id(21),shift_id:id(32)});
  await db.query('insert into v2_schedules(id,restaurant_id,employee_id,work_date,area_id,shift_id,entry_type,notes) values($1,$2,$3,$4,$5,$6,$7,$8)',[foreignRow.id,foreign,foreignRow.employee_id,foreignRow.work_date,foreignRow.area_id,foreignRow.shift_id,foreignRow.entry_type,foreignRow.notes]);
  const before=await rows();
  const changes=scheduleChanges([asPayload(source,secondEmployee,date(10))],[occupied]);
  await assert.rejects(apply(200,changes,'copy',foreign),{code:'42501'});
  await assert.rejects(apply(201,[{before:foreignRow,after:{...foreignRow,notes:'Injected'}}],'copy'),{code:'40001'});
  for(const patch of [{employee_id:id(12)},{area_id:id(21)},{shift_id:id(32)}]){
   await assert.rejects(apply(202,[{...changes[0],after:{...changes[0].after,...patch}}],'copy'),{code:'23514'});
   assert.deepEqual(await rows(),before);
  }
  await assert.rejects(apply(203,[{...changes[0],after:{...changes[0].after,restaurant_id:foreign}}],'copy'),{code:'22023'});
  assert.deepEqual(await rows(),before);
  assert.equal((await db.query('select count(*) from v2_schedule_change_receipts')).rows[0].count,0);
 } finally {await db.close()}
});

test('Undo of a mixed paste refuses a later change without partially restoring the other cells',async()=>{
 const {db,insert,rows,apply,undo}=await fixture();
 try {
  await db.exec(sql);
  const source=row(100,1),occupied=row(101,10,{employee_id:secondEmployee});
  await insert(source);await insert(occupied);
  const changes=scheduleChanges([asPayload(source,secondEmployee,date(10)),asPayload(source,secondEmployee,date(11))],[occupied],()=>id(102));
  await apply(200,changes,'copy');
  await db.query('update v2_schedules set notes=$1 where id=$2',['Later edit to new pasted schedule',id(102)]);
  const before=await rows();
  await assert.rejects(undo(200),{code:'40001'});assert.deepEqual(await rows(),before);
  assert.equal((await db.query('select undone_at from v2_schedule_change_receipts')).rows[0].undone_at,null);
 } finally {await db.close()}
});
