const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
async function mount(t){
 let esbuild,JSDOM;try{esbuild=require('esbuild');({JSDOM}=require(process.env.UNOMESA_JSDOM_MODULE||'jsdom'));}catch{t.skip('Requires esbuild and jsdom');return;}
 const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-copy-dialog-'));
 const write=(name,content)=>{const file=path.join(temp,name);fs.writeFileSync(file,content);return file;};
 const mocks=write('mocks.tsx',`
 import React from 'react';
 const qa:any=(window as any).qa={user:'owner',calls:[],reads:[],release:null,hold:false,permissions:true};
 const row=(id:string,date:string,notes:string)=>({id,employee_id:'alice',work_date:date,area_id:'bar',shift_id:'opening',entry_type:'work',color:null,break_start:'12:00:00',break_end:'13:00:00',notes});
 qa.rows=[row('source','2026-11-01','Copied note'),row('second','2026-11-02','Second note'),row('existing','2026-11-08','Destination original')];
 export const SESSION_SIGN_OUT_EVENT='session-sign-out';
 export const supabase={auth:{onAuthStateChange:(callback:any)=>{qa.auth=callback;callback('INITIAL_SESSION',{user:{id:qa.user}});return {data:{subscription:{unsubscribe(){}}}}},getSession:async()=>({data:{session:qa.user?{user:{id:qa.user}}:null},error:null})},from:()=>{
  const filters:any={};const query:any={select(){return query},eq(k:string,v:string){filters[k]=v;return query},gte(k:string,v:string){filters.from=v;return query},lte(k:string,v:string){filters.to=v;return query},order(){return query},range:async()=>{
   qa.reads.push({...filters});if(qa.hold)await new Promise(resolve=>{const previous=qa.release;qa.release=()=>{previous?.();resolve(null)}});
   return {data:qa.rows.filter((r:any)=>r.work_date>=filters.from&&r.work_date<=filters.to),error:null};
  }};return query;
 }};
 export const requirePermission=async()=>{if(!qa.permissions)throw new Error('Sin permiso');};
 export const useAppPreferences=()=>({language:'es'});
 export const Modal=({title,close,children}:any)=><section role="dialog" aria-label={title}><h2>{title}</h2>{children}</section>;
 `);
 const fixture=write('fixture.tsx',`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {ScheduleCopyDialog} from '@/components/schedule-copy-dialog';
 const employees=[{id:'alice',name:'Alicia',area_id:'bar',active:true},{id:'bob',name:'Bruno',area_id:'bar',active:true},{id:'carla',name:'Carla',area_id:'kitchen',active:true}].map(x=>({...x,employee_code:x.id,phone:''}));
 function App(){const [show,setShow]=useState(true);const qa:any=(window as any).qa;qa.hide=()=>setShow(false);return show?<ScheduleCopyDialog restaurantId="restaurant-a" month="2026-11" initialArea="bar" areas={[{id:'bar',name:'Bar',active:true,color:''},{id:'kitchen',name:'Cocina',active:true,color:''}]} employees={employees} close={()=>{qa.closed=true;setShow(false)}} onSaved={()=>qa.saved=true} apply={async(changes,label)=>{qa.calls.push(JSON.parse(JSON.stringify({changes,label})));if(qa.fail)throw new Error('Estos horarios cambiaron. Revisa nuevamente.');return {id:'action',count:changes.length,label}}}/>:null;}
 createRoot(document.getElementById('root')!).render(<App/>);
 `);
 const remap=new Set(['@/components/app-preferences','@/components/dashboard-ui','@/lib/supabase','@/lib/permissions']);
 await esbuild.build({entryPoints:[fixture],bundle:true,outdir:temp,entryNames:'bundle',format:'iife',platform:'browser',jsx:'automatic',nodePaths:[path.join(root,'node_modules')],define:{'process.env.NODE_ENV':'"development"','process.env':'{}'},logLevel:'silent',plugins:[{name:'fixture',setup(build){build.onResolve({filter:/^@\//},args=>{if(remap.has(args.path))return {path:mocks};const prefix=path.join(root,args.path.slice(2));return {path:[prefix,prefix+'.ts',prefix+'.tsx'].find(f=>fs.existsSync(f))};});}}]});
 const dom=new JSDOM('<html><body><div id="root"></div></body></html>',{url:'https://test.invalid',pretendToBeVisual:true,runScripts:'outside-only'}),w=dom.window,errors=[];
 w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;
 w.addEventListener('error',e=>errors.push(e.error?.message||e.message));w.fetch=async()=>{throw new Error('No external requests');};w.eval(fs.readFileSync(path.join(temp,'bundle.js'),'utf8'));
 const settle=()=>new Promise(resolve=>setTimeout(resolve,15));
 const wait=async(check)=>{for(let i=0;i<100;i++){if(check())return;await settle();}throw new Error('Timeout: '+w.document.body.textContent);};
 const button=(text)=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===text);
 const input=(label)=>[...w.document.querySelectorAll('input')].find(n=>n.closest('label')?.textContent.startsWith(label));
 const change=(node,value)=>{Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new w.Event('input',{bubbles:true}));};
 await wait(()=>button('Revisar copia'));await settle();
 t.after(()=>{assert.deepEqual(errors,[]);w.close();fs.rmSync(temp,{recursive:true,force:true});});
 return {w,settle,wait,button,input,change};
}

test('copy form starts with a simple range, defaults to current-area employees and never writes while reviewing',async t=>{
 const h=await mount(t);if(!h)return;const {w}=h;
 assert.equal(w.document.querySelectorAll('input[type=date]').length,3);
 assert.match(w.document.querySelector('.scheduleCopyPeopleSection summary').textContent,/2 empleados · Bar/);
 assert.equal(w.document.querySelector('.scheduleCopyPeopleSection details').open,false);
 assert.equal(h.input('Reemplazar horarios existentes').checked,false);
 assert.equal(w.qa.reads.length,0);assert.equal(w.qa.calls.length,0);
 h.button('Revisar copia').click();await h.wait(()=>h.button('Confirmar copia'));
 assert.equal(w.qa.calls.length,0);assert.equal(w.qa.reads.length,2);assert.ok(w.qa.reads.every(x=>x.restaurant_id==='restaurant-a'));
 assert.match(w.document.querySelector('.scheduleCopyCounts').textContent,/1nuevos0se reemplazan/);
 h.button('Confirmar copia').click();await h.wait(()=>w.qa.saved);
 assert.equal(w.qa.calls.length,1);assert.equal(w.qa.calls[0].changes.length,1);assert.equal(w.qa.calls[0].changes[0].after.work_date,'2026-11-09');assert.equal(w.qa.calls[0].changes[0].before,null);
});
test('explicit overwrite is previewed, requires confirmation and sends the reviewed destination snapshot',async t=>{
 const h=await mount(t);if(!h)return;const {w}=h;
 h.input('Reemplazar horarios existentes').click();await h.settle();h.button('Revisar copia').click();await h.wait(()=>h.button('Confirmar copia'));
 assert.match(w.document.querySelector('.scheduleCopyCounts').textContent,/1nuevos1se reemplazan/);assert.equal(w.qa.calls.length,0);
 w.qa.rows[2].notes='Concurrent update';h.button('Confirmar copia').click();await h.wait(()=>w.qa.saved);
 const changed=w.qa.calls[0].changes.find(c=>c.before);
 assert.equal(changed.before.notes,'Destination original');assert.equal(changed.before.id,'existing');assert.equal(changed.after.id,'existing');assert.equal(changed.after.notes,'Copied note');
 assert.equal(w.qa.rows[0].notes,'Copied note');
});
test('changing dates or replacement choice invalidates the preview; presets select a short period',async t=>{
 const h=await mount(t);if(!h)return;
 h.button('Una semana').click();await h.settle();h.change(h.input('Desde'),'2026-11-15');await h.settle();assert.equal(h.input('Hasta').value,'2026-11-21');assert.equal(h.input('Pegar a partir del').value,'2026-11-22');h.change(h.input('Desde'),'2026-11-01');await h.settle();h.button('Revisar copia').click();await h.wait(()=>h.button('Confirmar copia'));
 h.input('Reemplazar horarios existentes').click();await h.settle();assert.equal(h.button('Confirmar copia'),undefined);assert.ok(h.button('Revisar copia'));
 h.button('Un día').click();await h.settle();assert.equal(h.input('Hasta').value,'2026-11-01');assert.equal(h.input('Pegar a partir del').value,'2026-11-02');
 h.button('Revisar copia').click();await h.wait(()=>h.button('Confirmar copia'));h.change(h.input('Pegar a partir del'),'2026-11-15');await h.settle();assert.equal(h.button('Confirmar copia'),undefined);
 assert.equal(h.w.qa.calls.length,0);
});
test('a changed session rejects a reviewed copy and permission denial cannot read or write schedules',async t=>{
 const h=await mount(t);if(!h)return;
 h.button('Revisar copia').click();await h.wait(()=>h.button('Confirmar copia'));h.w.qa.user='other-user';h.button('Confirmar copia').click();await h.wait(()=>h.w.document.querySelector('[role=alert]'));
 assert.match(h.w.document.querySelector('[role=alert]').textContent,/sesión cambió/);assert.equal(h.w.qa.calls.length,0);assert.equal(h.button('Confirmar copia'),undefined);
 h.w.qa.permissions=false;const reads=h.w.qa.reads.length;h.button('Revisar copia').click();await h.wait(()=>h.w.document.querySelector('[role=alert]')?.textContent.includes('Sin permiso'));
 assert.equal(h.w.qa.reads.length,reads);assert.equal(h.w.qa.calls.length,0);
});
test('an in-flight review cannot revive a closed dialog or issue writes',async t=>{
 const h=await mount(t);if(!h)return;h.w.qa.hold=true;h.button('Revisar copia').click();await h.wait(()=>h.w.qa.reads.length===2);
 h.w.qa.hide();await h.settle();h.w.qa.release();await h.settle();assert.equal(h.w.document.querySelector('[role=dialog]'),null);assert.equal(h.w.qa.calls.length,0);
});

test('auth identity changes clear reviewed schedules, while token refresh preserves the review',async t=>{
 const h=await mount(t);if(!h)return;h.button('Revisar copia').click();await h.wait(()=>h.button('Confirmar copia'));
 h.w.qa.auth('TOKEN_REFRESHED',{user:{id:'owner'}});await h.settle();assert.ok(h.button('Confirmar copia'));
 h.w.qa.auth('SIGNED_IN',{user:{id:'other-user'}});await h.settle();assert.equal(h.button('Confirmar copia'),undefined);assert.equal(h.w.document.querySelector('.scheduleCopySummary'),null);assert.equal(h.w.qa.calls.length,0);
});
