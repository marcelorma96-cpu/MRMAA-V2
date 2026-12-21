const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');

// Real hook, clipboard planner and shared modal; only persistence/auth context
// are synthetic. These assertions cover DOM behavior, not physical touch layout.
async function mount(t) {
  const root = path.resolve(__dirname, '..');
  const requireApp = Module.createRequire(path.join(root, 'package.json'));
  let esbuild, JSDOM;
  try { esbuild=requireApp('esbuild'); ({JSDOM}=require(process.env.UNOMESA_JSDOM_MODULE||'jsdom')); }
  catch { t.skip('Requires esbuild and jsdom; set UNOMESA_JSDOM_MODULE'); return null; }
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-paste-ui-'));
  const write=(name,text)=>{const file=path.join(temp,name);fs.writeFileSync(file,text);return file};
  const prefs=write('preferences.ts',`export const useAppPreferences=()=>({language:'es',t:(s:any)=>s});export const formatAppMoney=(v:any)=>String(v);`);
  const fixture=write('fixture.tsx',`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useScheduleGridTools} from '@/components/schedule-grid-tools';
import {cellKey} from '@/lib/schedule-grid';
const people=[['a','Ana','bar'],['b','Beatriz','bar']].map(([id,name,area_id])=>({id,name,area_id,active:true,employee_code:id,phone:''}));
const row=(id:string,employee_id:string,date:string,notes:string)=>({id,employee_id,work_date:date,area_id:'bar',shift_id:'shift',entry_type:'work',color:'#ccfbf1',break_start:'12:00:00',break_end:'13:00:00',notes});
const initial=[row('source','a','2026-11-01','source note'),row('second','a','2026-11-03','second note'),row('occupied','b','2026-11-05','original destination')];
const qa:any={writes:[],done:[],mode:'ok',release:null};(window as any).qa=qa;
function App(){
 const [enabled,enable]=useState(true),[blocked,block]=useState(false),[month,setMonth]=useState('2026-11'),[identity,setIdentity]=useState('restaurant|user|1'),[revision,setRevision]=useState(0);
 const [rows,setRows]=useState(()=>new Map(initial.map(r=>[cellKey(r),r])));
 const [shiftActive,activateShift]=useState(true);
 const days=Array.from({length:30},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
 qa.enable=enable;qa.block=block;qa.month=setMonth;qa.identity=setIdentity;qa.filter=()=>setRevision(v=>v+1);qa.activateShift=activateShift;
 qa.changeDestination=()=>setRows(previous=>new Map([...previous].map(([key,value])=>[key,value.id==='occupied'?{...value,notes:'new server version'}:value])));
 const grid=useScheduleGridTools({scope:month+revision,clipboardScope:identity,en:false,enabled,blocked,people,destinations:people,days,rows,format:'24h',
 shifts:[{id:'shift',name:'Apertura',start_time:'08:00',end_time:'17:00',active:shiftActive,break_minutes:60,schedule_area_ids:[]}],
 done:(message:string)=>qa.done.push(message),apply:async()=>{throw new Error('Unexpected edit or move')},
 paste:async(changes)=>{
  qa.writes.push(JSON.parse(JSON.stringify(changes)));
  if(qa.mode==='fail')throw new Error('Estos horarios cambiaron. Revisa el calendario.');
  if(qa.mode==='hold')await new Promise(resolve=>qa.release=resolve);
  setRows(previous=>{const next=new Map(previous);for(const change of changes)if(change.after)next.set(cellKey(change.after),change.after);return next});
  return changes.length;
 }});
 qa.selected=[...grid.selected];qa.rows=[...rows.values()];
 return <main className="scheduleModule">{grid.tools}<section className="monthlyWrap"><div className="monthlyTable">
 {people.map(person=><div className="monthRow" key={person.id}><b>{person.name}</b>{days.map(date=>{const cell={employee_id:person.id,work_date:date};return <button key={date} data-grid-employee={person.id} data-grid-date={date} aria-pressed={grid.active?grid.selected.has(cellKey(cell)):undefined} onClick={e=>grid.hit(e,cell)}>{rows.get(cellKey(cell))?.notes||'Libre'}</button>})}</div>)}
 </div></section></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
`);
  const candidates=file=>[file,file+'.ts',file+'.tsx',file+'.js'].find(fs.existsSync);
  await esbuild.build({entryPoints:[fixture],bundle:true,outdir:temp,entryNames:'bundle',format:'iife',platform:'browser',jsx:'automatic',nodePaths:[path.join(root,'node_modules')],define:{'process.env.NODE_ENV':'"development"','process.env':'{}'},logLevel:'silent',plugins:[{name:'isolated-paste',setup(build){
    const resolve=args=>{const file=candidates(args.path.startsWith('@/')?path.join(root,args.path.slice(2)):path.resolve(args.resolveDir,args.path));return file?{path:file===path.join(root,'components/app-preferences.tsx')?prefs:file}:undefined};
    build.onResolve({filter:/^@\//},resolve);build.onResolve({filter:/^\.\//},resolve);
  }}]});
  const dom=new JSDOM('<!doctype html><html lang="es"><body><div id="root"></div></body></html>',{url:'https://test.invalid/',pretendToBeVisual:true,runScripts:'outside-only'}),w=dom.window,errors=[];
  w.fetch=async()=>{throw new Error('External requests are forbidden')};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollBy=()=>{};
  w.addEventListener('error',event=>errors.push(event.error?.message||event.message));
  w.eval(fs.readFileSync(path.join(temp,'bundle.js'),'utf8'));
  const settle=()=>new Promise(resolve=>setTimeout(resolve,20));
  const button=text=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===text);
  const wait=async(check,label)=>{for(let i=0;i<100;i++){if(check())return;await settle()}throw new Error(label+': '+w.document.body.textContent)};
  const tap=async(employee,day,month='2026-11')=>{const cell=w.document.querySelector('[data-grid-employee="'+employee+'"][data-grid-date="'+month+'-'+String(day).padStart(2,'0')+'"]');assert.ok(cell);cell.click();await settle()};
  const click=async(text)=>{const b=button(text);assert.ok(b,'button '+text);assert.equal(b.disabled,false,'enabled '+text);b.click();await settle()};
  const dialog=()=>w.document.querySelector('[role="dialog"]');
  const json=value=>JSON.parse(JSON.stringify(value));
  t.after(()=>{assert.deepEqual(errors,[]);w.close();fs.rmSync(temp,{recursive:true,force:true})});
  await wait(()=>button('Seleccionar casillas'),'grid ready');
  const copy=async()=>{await click('Seleccionar casillas');await tap('a',1);await click('Copiar')};
  return {w,button,click,tap,dialog,settle,wait,json,copy};
}

test('copy is read-only; paste previews an occupied cell and retains its ID and original snapshot',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();
 assert.equal(h.w.qa.writes.length,0);assert.deepEqual(h.json(h.w.qa.selected),[]);
 await h.tap('b',5);await h.click('Pegar');assert.ok(h.dialog());
 assert.equal(h.w.qa.writes.length,0,'review does not write');
 assert.match(h.dialog().textContent,/original destination/);assert.match(h.dialog().textContent,/source note/);
 await h.click('Confirmar pegado');await h.wait(()=>h.w.qa.writes.length===1,'paste saved');
 const [change]=h.json(h.w.qa.writes[0]);
 assert.equal(change.before.id,'occupied');assert.equal(change.before.notes,'original destination');assert.equal(change.after.id,'occupied');assert.equal(change.after.notes,'source note');
 assert.equal(h.w.qa.rows.find(r=>r.id==='source').notes,'source note','source retained');
});

test('single copied schedule fills several destinations only after confirmation',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();await h.tap('b',5);await h.tap('b',6);await h.click('Pegar');
 assert.equal(h.w.qa.writes.length,0);await h.click('Confirmar pegado');
 const changes=h.json(h.w.qa.writes[0]);assert.equal(changes.length,2);assert.equal(changes.filter(c=>c.before).length,1);assert.equal(changes.filter(c=>!c.before).length,1);assert.ok(changes.every(c=>c.after.notes==='source note'));
});

test('clipboard survives month loading and filtering but not auth or restaurant changes',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();
 h.w.qa.filter();await h.settle();assert.ok(h.w.document.body.textContent.includes('horarios copiados'));
 h.w.qa.enable(false);h.w.qa.month('2026-12');await h.settle();h.w.qa.enable(true);await h.settle();
 if(h.button('Seleccionar casillas'))await h.click('Seleccionar casillas');
 await h.tap('b',6,'2026-12');await h.click('Pegar');assert.ok(h.dialog());assert.equal(h.w.qa.writes.length,0);
 h.w.qa.identity('other-restaurant|other-user|2');await h.settle();assert.equal(h.dialog(),null);assert.equal(h.w.qa.writes.length,0);
 assert.ok(!h.button('Pegar')||h.button('Pegar').disabled,'foreign clipboard is not usable');
});

test('preview cannot commit while writes are blocked and double submission is locked',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();await h.tap('b',5);await h.click('Pegar');
 h.w.qa.block(true);await h.settle();assert.ok(!h.button('Confirmar pegado')||h.button('Confirmar pegado').disabled);assert.equal(h.w.qa.writes.length,0);
 h.w.qa.block(false);await h.settle();h.w.qa.mode='hold';const confirm=h.button('Confirmar pegado');assert.ok(confirm);confirm.click();confirm.click();await h.settle();assert.equal(h.w.qa.writes.length,1);
 h.w.qa.release();await h.settle();
});

test('failed paste retains the server error and never reports success',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();await h.tap('b',5);await h.click('Pegar');h.w.qa.mode='fail';await h.click('Confirmar pegado');
 assert.equal(h.w.qa.writes.length,1);assert.equal(h.w.qa.done.length,0);assert.match(h.w.document.body.textContent,/horarios cambiaron/);assert.equal(h.w.qa.rows.find(r=>r.id==='occupied').notes,'original destination');
});


test('unchanged source-to-self paste has no writable operation or undo action',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();await h.tap('a',1);await h.click('Pegar');
 assert.ok(h.dialog());assert.equal(h.button('Confirmar pegado').disabled,true);assert.equal(h.w.qa.writes.length,0);assert.match(h.dialog().textContent,/ya coinciden/);
});

test('review freezes destination snapshot through live refresh and revalidates disabled shifts',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();await h.tap('b',5);await h.click('Pegar');
 h.w.qa.changeDestination();await h.settle();await h.click('Confirmar pegado');
 assert.equal(h.w.qa.writes[0][0].before.notes,'original destination','server receives exact reviewed before snapshot to reject concurrent writes');
 await h.wait(()=>!h.dialog()&&h.w.qa.done.length===1,'first save completed');await h.settle();await h.tap('b',6);await h.click('Pegar');h.w.qa.activateShift(false);await h.settle();await h.click('Confirmar pegado');
 assert.equal(h.w.qa.writes.length,1,'inactive catalog blocks second write');assert.match(h.w.document.body.textContent,/Cambió un empleado o turno/);
});

test('permission loss closes preview without writing and late completion cannot report to a new identity',async t=>{
 const h=await mount(t);if(!h)return;await h.copy();await h.tap('b',5);await h.click('Pegar');h.w.qa.enable(false);h.w.qa.identity('');await h.settle();
 assert.equal(h.dialog(),null);assert.equal(h.w.qa.writes.length,0);
 h.w.qa.enable(true);h.w.qa.identity('restaurant|user|3');await h.settle();await h.copy();await h.tap('b',5);await h.click('Pegar');h.w.qa.mode='hold';await h.click('Confirmar pegado');
 h.w.qa.identity('other|user|4');await h.settle();h.w.qa.release();await h.settle();assert.equal(h.w.qa.done.length,0);assert.equal(h.dialog(),null);
});
