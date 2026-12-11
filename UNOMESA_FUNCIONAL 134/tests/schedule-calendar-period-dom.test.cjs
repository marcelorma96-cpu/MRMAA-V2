const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Exercise MonthlySchedules, the real calendar grid, clipboard and date readers.
// Only dashboard providers, persistence and unrelated export/catalog dialogs are stubbed.
async function mount(t, { canEdit = true, anotherArea = false } = {}) {
  let esbuild, JSDOM;
  try {
    esbuild = require('esbuild');
    ({ JSDOM } = require(process.env.UNOMESA_JSDOM_MODULE || 'jsdom'));
  } catch { t.skip('Requires esbuild and jsdom'); return; }
  const project = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-calendar-period-'));
  const mocks = path.join(dir, 'providers.tsx');
  const entry = path.join(dir, 'calendar.tsx');
  fs.writeFileSync(mocks, `
    import React from 'react';
    const row=(id,date,notes)=>({id,work_date:date,notes,entry_type:'permission',area_id:'dish',employee_id:'ana',shift_id:null,color:null,break_start:null,break_end:null});
    const qa=window.qa={reads:[],writes:[],noteWrites:[],hold:'',release:null,rows:[
      row('nov','2026-11-30','Nov original'),row('dec','2026-12-01','Dic original'),
      row('jan','2027-01-01','Ene original')
    ],notes:[{month:'2026-11',area:'dish',text:'Turno noviembre'},{month:'2026-12',area:'dish',text:'Turno diciembre'}]};
    export const supabase={
      from(table){
        if(!['v2_schedules','v2_employees','v2_shifts','v2_areas'].includes(table))throw Error('Unexpected table '+table);
        const where={};
        const q={select:()=>q,eq:(field,value)=>{where[field]=value;return q},
          in:async(_,ids)=>{
            const {data}=await readCatalog(supabase,where.restaurant_id,table);
            return {data:data.filter(row=>ids.includes(row.id)&&(!where.active||row.active)),error:null};
          },
          gte:(_,value)=>{where.from=value;return q},lte:(_,value)=>{where.to=value;return q},order:()=>q,
          range:async()=>{
            qa.reads.push({...where});
            if(qa.fail===where.from)return {data:null,error:new Error("Consulta interrumpida")};
            if(qa.hold===where.from)await new Promise(resolve=>{qa.release=resolve});
            return {data:qa.rows.filter(row=>row.work_date>=where.from&&row.work_date<=where.to),error:null};
          }};
        return q;
      },
      async rpc(name,args){
        if(args.p_restaurant!=='test-restaurant')throw Error('Wrong tenant');
        if(name==='v2_get_schedule_area_notes')return {data:qa.notes.filter(n=>n.month>=args.p_from.slice(0,7)&&n.month<=args.p_to.slice(0,7)),error:null};
        if(name==='v2_set_schedule_area_note'){
          qa.noteWrites.push({...args});
          qa.notes=qa.notes.map(n=>n.month===args.p_month.slice(0,7)&&n.area===args.p_area?{...n,text:args.p_text}:n);
          return {error:null};
        }
        throw Error(name);
      }
    };
    export const readCatalog=async(_,tenant,table,order,activeOnly)=>{
      if(tenant!=='test-restaurant')throw Error('Wrong tenant');
      const data=table==='v2_areas'?[{id:'dish',name:'Dish',active:true,color:'#8b7869'}]:
        table==='v2_employees'?[{id:'ana',name:'Ana',employee_code:'1',area_id:'dish',active:!qa.anaInactive}]:[];
      if (${anotherArea} && table==='v2_areas') data.push({id:'caja',name:'Caja',active:true,color:'#515151'});
      if (${anotherArea} && table==='v2_employees') data.push({id:'luz',name:'Luz',employee_code:'2',area_id:'caja',active:true});
      return {data:activeOnly?data.filter(row=>row.active):data,error:null};
    };
    export const useScheduleUndo=({onChanged})=>({
      scope:'test-restaurant|owner|1',ready:true,busy:false,error:'',last:null,
      apply:async(changes,label)=>{
        qa.writes.push({changes,label});
        for(const change of changes) {
          qa.rows=qa.rows.filter(row=>row.id!==change.before?.id);
          if(change.after)qa.rows.push(change.after);
        }
        await onChanged();
        return {count:changes.length};
      }
    });
    export const useRefreshTask=callback=>{qa.refresh=callback},useModulePending=()=>{},usePanelSwipe=()=>{},useDataRefresh=()=>0,useOnDataRefresh=()=>{};
    export const useUnsavedChanges=()=>()=>{},useDraftBaseline=()=>({dirty:false,markSaved(){}}),useAppMode=()=>false;
    export const useAppPreferences=()=>({language:'es'}),confirmApp=async()=>true,appLocale=()=>'es-GT',currentAppLanguage=()=>'es';
    export const requirePermission=async()=>{},ACCESS_DENIED='Denegado',useExcelExportAccess=()=>({allowed:true});
    export const useSuccessToast=()=>()=>{},recordAuditActivity=()=>{},SYNC_EVENT='sync-local';
    export const Modal=({title,children})=><section role="dialog"><h2>{title}</h2>{children}</section>;
    export const AppOptions=({children})=><>{children}</>,AppContextPanel=AppOptions,EventTimeInput=()=>null;
    export const ScheduleCopyDialog=()=>null,ScheduleCatalogDialog=()=>null,ScheduleCatalogActions=()=>null;
    export const needsNativePdfViewer=()=>false,openQuotePrintDocument=blob=>({opened:false,url:URL.createObjectURL(blob)}),reserveQuotePrintWindow=()=>null;
  `);
  fs.writeFileSync(entry, `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {MonthlySchedules} from '@/components/schedules-module';
    createRoot(document.getElementById('root')).render(<MonthlySchedules restaurantId="test-restaurant" canEdit={${canEdit}}/>);
  `);
  const mocked = new Set(['use-panel-swipe','pull-refresh','presentation-loading','app-context','success-toast','account-access','supabase','permissions','print','excel-permission','app-preferences','unsaved-changes','restaurant-sync','audit-activity','dashboard-ui','schedule-catalog-dialog','schedule-copy-dialog','use-schedule-undo']);
  await esbuild.build({ entryPoints:[entry], bundle:true, outdir:dir, entryNames:'app', platform:'browser', format:'iife', jsx:'automatic', nodePaths:[path.join(project,'node_modules')], logLevel:'silent', define:{'process.env.NODE_ENV':'"development"','process.env':'{}'}, plugins:[{
    name:'local-fixture',setup(build) {
      build.onResolve({filter:/^(?:@\/|\.)/},args=>{
        if(mocked.has(path.basename(args.path)))return {path:mocks};
        if(args.path.startsWith('@/')){
          const p=path.join(project,args.path.slice(2));
          const file=[p,p+'.ts',p+'.tsx'].find(fs.existsSync);
          if(file)return {path:file};
        }
      });
    }
  }] });
  const dom=new JSDOM('<html lang="es"><div id="root"></div></html>',{url:'https://example.invalid',pretendToBeVisual:true,runScripts:'outside-only'});
  const w=dom.window, doc=w.document, errors=[];
  w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.fetch=()=>{throw Error('External requests are forbidden')};
  w.Date=class extends Date {
    constructor(...args){ super(...(args.length?args:[Date.UTC(2026,10,29,12)])); }
    static now(){return Date.UTC(2026,10,29,12);}
  };
  w.addEventListener('error',e=>errors.push(e.error?.message||e.message));
  t.after(()=>{w.close();fs.rmSync(dir,{recursive:true,force:true});assert.deepEqual(errors,[])});
  w.eval(fs.readFileSync(path.join(dir,'app.js'),'utf8'));
  const settle=()=>new Promise(resolve=>setTimeout(resolve,16));
  async function wait(check,label) {
    for(let n=0;n<110;n++){if(check())return;await settle();}
    throw Error(label+' '+errors.join(', ')+' '+doc.body.textContent.slice(-900));
  }
  const button=(label,el=doc)=>[...el.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
  const cell=date=>doc.querySelector('[data-grid-employee="ana"][data-grid-date="'+date+'"]');
  async function click(node){assert.ok(node,'control exists: '+doc.querySelector('.gridTools')?.textContent+' errors: '+errors.join(', '));assert.equal(node.disabled,false);node.click();await settle();}
  async function change(node,value) {
    assert.ok(node,'field exists');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value').set.call(node,value);
    node.dispatchEvent(new w.Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
    await settle();
  }
  const dates=()=>[...doc.querySelectorAll('.monthRow [data-grid-date]')].map(n=>n.dataset.gridDate);
  await wait(()=>cell('2026-11-30')?.title.includes('Nov original'),'November loaded');
  return {w,doc,qa:w.qa,button,cell,click,change,dates,wait,settle};
}

test('a single employee row crosses November into December and December into January, with dates scoped to the selected restaurant',async t=>{
  const h=await mount(t);if(!h)return;
  assert.equal(h.dates().length,30);
  await h.click(h.button('2 meses'));
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Dic original'),'December loaded');
  assert.equal(h.doc.querySelectorAll('.monthRow').length,1);
  assert.equal(h.dates().length,61);
  assert.deepEqual(h.dates().slice(29,32),['2026-11-30','2026-12-01','2026-12-02']);
  const chooseMonth=h.doc.querySelector('[aria-label="Mes inicial"]');
  await h.change(chooseMonth,'12');
  await h.wait(()=>h.cell('2027-01-01')?.title.includes('Ene original'),'January loaded');
  assert.equal(h.dates().length,62);
  assert.deepEqual(h.dates().slice(30,33),['2026-12-31','2027-01-01','2027-01-02']);
  assert.ok(h.qa.reads.every(q=>q.restaurant_id==='test-restaurant'&&q.from.slice(0,7)===q.to.slice(0,7)));
  await h.click(h.button('1 mes'));
  await h.wait(()=>h.dates().length===31,'Single month restored');
  assert.equal(h.cell('2027-01-01'),null);
  assert.equal(h.qa.writes.length,0);
});

test('opening December from an area header supports pasting, editing and monthly instructions in that same grid',async t=>{
  const h=await mount(t);if(!h)return;
  const area=h.cell('2026-11-30').closest('.monthlyArea');
  await h.click(h.button('Ver diciembre',area));
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Dic original'),'December loaded');
  assert.equal(h.cell('2026-11-30').nextElementSibling,h.cell('2026-12-01'));
  assert.equal(h.qa.writes.length,0,'opening December only changes the view');
  await h.settle();
  await h.click(h.button('Seleccionar casillas'));
  await h.wait(()=>h.doc.querySelector('.gridToolsActive'),'Selection activated');
  await h.click(h.cell('2026-11-30'));await h.click(h.button('Copiar'));
  await h.click(h.cell('2026-12-01'));await h.click(h.button('Pegar'));
  const preview=h.doc.querySelector('[role=dialog]');
  assert.match(preview.textContent,/Dic original/);assert.match(preview.textContent,/Nov original/);
  assert.equal(h.qa.writes.length,0);
  await h.click(h.button('Confirmar pegado'));
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Nov original'),'Paste reload');
  const [change]=h.qa.writes[0].changes;
  assert.deepEqual([change.before.id,change.after.id,change.after.work_date],['dec','dec','2026-12-01']);
  await h.click(h.doc.querySelector('[aria-label="Salir de selección"]'));
  await h.click(h.cell('2026-12-01'));
  await h.change(h.doc.querySelector('input[placeholder="Notas o motivo"]'),'Changed in December');
  await h.click(h.button('Guardar o modificar fecha'));
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Changed in December'),'second month edited');
  assert.equal(h.qa.writes[1].changes[0].before.id,'dec');
  const decemberNote=[...h.doc.querySelectorAll('.areaScheduleNote')].find(n=>n.textContent.includes('Turno diciembre'));
  await h.click(decemberNote.querySelector('button'));
  await h.change(decemberNote.querySelector('textarea'),'Diciembre editado');
  await h.click(h.button('Guardar',decemberNote));await h.wait(()=>h.qa.noteWrites.length===1,'note saved');
  assert.deepEqual([h.qa.noteWrites[0].p_month,h.qa.noteWrites[0].p_expected],['2026-12-01','Turno diciembre']);
  assert.ok(h.doc.body.textContent.includes('Turno noviembre'));
});

test('a slow response for the old second month cannot replace a newly selected range',async t=>{
  const h=await mount(t);if(!h)return;
  h.qa.hold='2026-12-01';
  await h.click(h.button('2 meses'));await h.wait(()=>h.qa.release,'December query held');
  assert.equal(h.cell('2026-12-01'),null,'partially loaded destinations stay unavailable');
  const release=h.qa.release;h.qa.hold='';
  await h.change(h.doc.querySelector('.monthSelectors select'),'12');
  await h.wait(()=>h.cell('2027-01-01')?.title.includes('Ene original'),'new range loaded');
  release();await h.settle();
  assert.equal(h.cell('2026-11-30'),null);
  assert.match(h.cell('2027-01-01').title,/Ene original/);
  assert.equal(h.qa.writes.length,0);
});

test('print defaults span the visible months and keep a custom week when switching views',async t=>{
  const h=await mount(t);if(!h)return;
  await h.click(h.button('2 meses'));
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Dic original'),'December loaded');
  await h.click(h.button('Imprimir'));
  const printDates=()=>[...h.doc.querySelectorAll('.scheduleOutputFields input[type=date]')];
  assert.deepEqual(printDates().map(n=>n.value),['2026-11-01','2026-12-31']);
  await h.change(printDates()[0],'2026-11-30');await h.change(printDates()[1],'2026-12-06');
  await h.click(h.button('Cancelar',h.doc.querySelector('[role=dialog]')));
  await h.click(h.button('1 mes'));await h.wait(()=>h.dates().length===30,'November only');
  await h.click(h.button('Imprimir'));
  assert.deepEqual(printDates().map(n=>n.value),['2026-11-30','2026-12-06']);
  assert.equal(h.qa.writes.length,0);
});

test('the second month can be retried after a failed read without exposing partially loaded cells',async t=>{
  const h=await mount(t);if(!h)return;
  h.qa.fail='2026-12-01';
  await h.click(h.button('2 meses'));
  await h.wait(()=>h.button('Volver a cargar horarios'),'retry offered');
  assert.equal(h.dates().length,0);
  assert.equal(h.button('Seleccionar casillas'),undefined);
  h.qa.fail='';
  await h.click(h.button('Volver a cargar horarios'));
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Dic original'),'retried window');
  assert.equal(h.dates().length,61);
  assert.equal(h.doc.querySelector('.monthlyWrap [role=alert]'), null);
  assert.equal(h.qa.writes.length,0);
});


test('each area offers the next month to read-only users, including January after December',async t=>{
  const h=await mount(t,{canEdit:false,anotherArea:true});if(!h)return;
  const areas=()=>[...h.doc.querySelectorAll('.monthlyArea')];
  const areaFor=id=>h.doc.querySelector('[data-grid-employee="'+id+'"]').closest('.monthlyArea');
  assert.equal(areas().length,2);
  assert.ok(areas().every(area=>h.button('Ver diciembre',area)));
  await h.change(h.doc.querySelector('[aria-label="Mes inicial"]'),'12');
  await h.wait(()=>h.cell('2026-12-01')?.title.includes('Dic original'),'December loaded');
  assert.ok(areas().every(area=>h.button('Ver enero',area)));
  const caja=areaFor('luz');
  h.qa.hold='2027-01-01';
  await h.click(h.button('Ver enero',caja));
  await h.wait(()=>h.qa.release,'January read started');
  assert.equal(areaFor('luz'),caja,'the clicked area stays mounted while January loads');
  assert.equal(caja.querySelector('[data-grid-date="2027-01-01"]'),null);
  h.qa.release();
  await h.wait(()=>h.cell('2027-01-01')?.title.includes('Ene original'),'January loaded');
  assert.equal(areaFor('luz'),caja);
  assert.ok(h.button('Ir a enero',caja));
  const december=caja.querySelector('[data-grid-date="2026-12-31"]');
  const january=caja.querySelector('[data-grid-date="2027-01-01"]');
  assert.equal(december.nextElementSibling,january);
  assert.equal(january.getAttribute('aria-disabled'),'true');
  assert.equal(h.button('Seleccionar casillas'),undefined);
  assert.equal(h.qa.writes.length,0);
  assert.equal(h.qa.noteWrites.length,0);
});


test('the previous print link is retired and revoked when a refreshed roster excludes an employee',async t=>{
  const h=await mount(t);if(!h)return;
  const revoked=[];
  h.w.URL.createObjectURL=()=> 'blob:https://example.invalid/test-roster-snapshot';
  h.w.URL.revokeObjectURL=url=>revoked.push(url);
  await h.click(h.button('Imprimir'));
  await h.click(h.button('Imprimir',h.doc.querySelector('[role=dialog]')));
  const shortcut=()=>[...h.doc.links].find(link=>link.textContent==='Abrir PDF');
  await h.wait(shortcut,'Previous PDF is available');
  const previous=shortcut().href;
  h.qa.anaInactive=true;
  await h.qa.refresh();
  await h.wait(()=>!h.cell('2026-11-30'),'Inactive employee removed from calendar');
  assert.equal(shortcut()?.href,undefined,'Previous roster cannot be reopened from Horarios');
  await h.wait(()=>revoked.includes(previous),'Old document URL is revoked');
});
