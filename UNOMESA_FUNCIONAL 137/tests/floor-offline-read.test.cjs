const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),noop=()=>{},delay=()=>new Promise(resolve=>setTimeout(resolve,2));
// Execute the real FloorPlan, its effects/read queue and data helpers. Replace
// external RPCs and presentation-only children; no credentials or database.
function fixture(){
 let slots=[],cursor=0,scheduled=[],renderAgain=false,tree,key,props={restaurantId:'restaurant-a',restaurantName:'Local A',canEdit:true,canManageLayout:true},reads=[],mounted=[];
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='visible';doc.body={style:{}};doc.querySelector=()=>null;win.navigator={onLine:true};
 const hooks={
  useRef(value){const i=cursor++;return slots[i]??=( {current:value});},
  useState(value){const i=cursor++;if(!(i in slots))slots[i]={value:typeof value==='function'?value():value};return [slots[i].value,next=>{const value=typeof next==='function'?next(slots[i].value):next;if(!Object.is(value,slots[i].value)){slots[i].value=value;renderAgain=true;}}];},
  useMemo(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((v,n)=>!Object.is(v,old.deps[n])))slots[i]={value:fn(),deps};return slots[i].value;},
  useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||!deps||deps.some((v,n)=>!Object.is(v,old.deps?.[n]))){slots[i]={deps,cleanup:old?.cleanup};scheduled.push(()=>{slots[i].cleanup?.();slots[i].cleanup=fn();});}},
  useLayoutEffect(fn,deps){return hooks.useEffect(fn,deps)},useCallback(fn,deps){return hooks.useMemo(()=>fn,deps)},
 };
 const registration=()=>noop, map={viewport:{current:null},bindings:{},zoom:1,hand:false,panning:false,wide:false,setHand:noop,frame:noop,focusElements:noop};
 const proxy=new Proxy({},{get:(_,name)=>name==='__esModule'?true:noop});
 const mocks={
  react:hooks,
  '@/lib/supabase':{supabase:{rpc:(name,args)=>({abortSignal:signal=>new Promise(resolve=>reads.push({name,args,signal,resolve}))})}},
  '@/lib/app-mode':{isAppMode:()=>false},
  '@/lib/unsaved-changes':{confirmDiscardChanges:()=>true,useUnsavedChanges:()=>noop},
  './app-preferences':{useAppPreferences:()=>({language:'es'})},
  './success-toast':{useSuccessToast:()=>noop},
  './pull-refresh':{useRefreshRegistration:()=>registration,useRefreshTask:noop},
  './presentation-loading':{useModulePending:noop},
  './floor-touch':{FloorTouchContext:{Provider:'touch-provider'},FloorTouchPanel:'touch-panel',FloorTouchHeader:'touch-header',FloorTouchEdges:'touch-edges',FloorTouchOverlays:'touch-overlays',useTouchFloor:()=>false},
  './restaurant-sync':{useDataRefresh:()=>0},
  './use-remembered-view':{useRememberedView:(_key,_values,initial)=>hooks.useState(initial)},
  './event-name-pin':{useEventNamePin:()=>({dialog:null})},
  './floor-conflict-confirmation':{useFloorConflictConfirmation:()=>({}),saveWithFloorConfirmation:noop},
  './map-navigation':{useMapNavigation:()=>map,MapNavigation:'map-navigation'},
  './use-panel-swipe':{usePanelSwipe:noop},
  './dashboard-ui':{displayDate:value=>value,EventTimeInput:'event-time',Modal:'modal'},
  './restaurant-overview':{RestaurantOverview:'restaurant-overview'},
  '@/components/pull-refresh':{useRefreshTask:noop},
  '@/components/presentation-loading':{useModulePending:noop},
 };
 const cache=new Map(),allowed=new Set(['floor-plan','floor-area-bounds','floor-table-bounds','floor-table-label','floor-table-schedule','restaurant-map','floor-area-sync','floor-area-occupancy','local-date','initial-read','list-query','floor-area-label','floor-duration']);
 function load(file){
  if(cache.has(file))return cache.get(file).exports;
  const module={exports:{}};cache.set(file,module);
  const source=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(source,{module,exports:module.exports,AbortController,DOMException,Date,Intl,Map,Set,Math,JSON,Number,Error,structuredClone,document:doc,window:win,navigator:win.navigator,
   setTimeout,clearTimeout,setInterval:()=>0,clearInterval:noop,requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout,
   require:id=>{
    if(mocks[id])return mocks[id];
    if(id==='react/jsx-runtime'||id==='lucide-react')return require(id);
    const resolved=id.startsWith('@/')?id.slice(2):id.startsWith('.')?path.posix.join(path.posix.dirname(file),id):null;
    if(resolved?.startsWith('lib/')&&allowed.has(path.posix.basename(resolved)))return load(resolved+'.ts');
    if(resolved?.startsWith('components/'))return proxy;
    return proxy;
   }
  },{filename:file});return module.exports;
 }
 const {FloorPlan}=load('components/floor-plan.tsx');
 const nodes=()=>{const result=[];const visit=node=>{if(Array.isArray(node)){node.forEach(visit);return;}if(!node||typeof node!=='object')return;result.push(node);visit(node.props?.children)};visit(tree);return result;};
 const cleanup=()=>{for(const slot of slots)slot?.cleanup?.();slots=[];scheduled=[];};
 const render=next=>{
  if(next)props={...props,...next};
  const wrapper=FloorPlan(props);
  if(key!==wrapper.key){cleanup();key=wrapper.key;mounted.push(key);}
  let remaining=30;
  do{assert(remaining--,'render must settle');renderAgain=false;cursor=0;scheduled=[];tree=wrapper.type(wrapper.props);const callbacks=scheduled;scheduled=[];callbacks.forEach(fn=>fn());}while(renderAgain);
  return tree;
 };
 const settle=async()=>{await delay();render();await delay();render();};
 render();
 return {get reads(){return reads},get mounted(){return mounted},render,settle,cleanup,doc,win,nodes,header:()=>nodes().find(n=>n.type==='touch-header').props,
  refresh:()=>nodes().find(n=>n.type==='button'&&Array.isArray(n.props.children)&&n.props.children.includes('Actualizar')).props.onClick(),
  stable:()=>nodes().find(n=>n.props?.className==='floorStableView'),
  text:()=>nodes().filter(n=>typeof n.props?.children==='string').map(n=>n.props.children).join(' ')};
}
function snapshot(date,name='Cliente A'){
 return {integration_version:1,revision:1,layout:{areas:[{id:'area-a',name:'Salón A'}],tables:[{id:'table-a',areaId:'area-a',name:'M1',seats:4,shape:'square',x:30,y:40,rotation:0}]},reservations:[{id:'reservation-a',client_name:name,phone:'',event_date:date,event_time:'13:00',guests:2,status:'confirmada',area:'Salón A'}],seatings:[]};
}
async function loaded(){const f=fixture();await f.settle();const first=f.reads.shift(),date=first.args.p_date;first.resolve({data:snapshot(date),error:null,status:200});await f.settle();return {...f,date};}

test('the full-day toggle is the last control above the map and keeps the selected day and time',async()=>{
 const f=await loaded();try{
  const controls=()=>f.nodes().find(n=>n.props?.className==='floorToolbar floorMapControls');
  const toggle=()=>controls().props.children.at(-1);
  assert.equal(toggle().props.className,'secondary floorAllReservations');
  assert.equal(toggle().props['aria-pressed'],false);
  const time=f.header().time;
  toggle().props.onClick();await f.settle();
  assert.equal(toggle().props['aria-pressed'],true);
  assert.equal(f.header().allDay,true);
  assert.equal(f.header().date,f.date);
  toggle().props.onClick();await f.settle();
  assert.equal(f.header().allDay,false);
  assert.equal(f.header().time,time);
  assert.equal(f.header().date,f.date);
  f.header().onChange('2026-12-12');await f.settle();
  assert.equal(toggle().props.disabled,true);
 }finally{f.cleanup();}
});

test('floor retains the verified current-day snapshot during a transient refresh failure',async()=>{
 const f=await loaded();try{
  assert.equal(f.header().disabled,false);assert.equal(f.stable().props['aria-busy'],false);assert.match(f.text(),/Cliente A/);
  f.refresh();await f.settle();f.reads.shift().resolve({error:{message:'Failed to fetch'},status:0});await f.settle();
  assert.equal(f.header().disabled,false);assert.equal(f.stable().props['aria-busy'],false);assert.match(f.text(),/Cliente A/);
 }finally{f.cleanup();}
});

test('a different date never becomes ready from the old cached floor and a permission failure blocks current-day controls',async()=>{
 const f=await loaded();try{
  f.header().onChange('2026-12-12');await f.settle();assert.equal(f.header().disabled,true);
  f.reads.shift().resolve({error:{message:'Failed to fetch'},status:0});await f.settle();
  assert.equal(f.header().disabled,true);assert.equal(f.stable().props['aria-busy'],true);
  f.header().onChange(f.date);await f.settle();f.reads.shift().resolve({error:{code:'42501',message:'Denied'},status:401});await f.settle();
  assert.equal(f.header().disabled,true);assert.equal(f.stable().props['aria-busy'],true);
  assert(f.nodes().some(n=>n.props?.role==='alert'));
 }finally{f.cleanup();}
});

test('direct restaurant changes remount the floor, cancel the prior read and expose no prior restaurant snapshot',async()=>{
 const f=await loaded();try{
  f.refresh();await f.settle();const old=f.reads.shift();
  f.render({restaurantId:'restaurant-b',restaurantName:'Local B'});await f.settle();
  assert.equal(old.signal.aborted,true);assert.equal(f.header().restaurant,'Local B');assert.equal(f.header().disabled,true);assert.equal(f.header().count,0);
  assert.equal(f.stable(),undefined);assert.doesNotMatch(f.text(),/Cliente A|Salón A/);
  old.resolve({data:snapshot(f.date,'Cliente tardío A'),error:null,status:200});await f.settle();
  assert.equal(f.stable(),undefined);assert.doesNotMatch(f.text(),/Cliente tardío A/);
  const next=f.reads.shift();assert.equal(next.args.p_restaurant_id,'restaurant-b');next.resolve({data:snapshot(next.args.p_date,'Cliente B'),error:null,status:200});await f.settle();
  assert.equal(f.header().disabled,false);assert.match(f.text(),/Cliente B/);assert.doesNotMatch(f.text(),/Cliente A|Cliente tardío A/);
 }finally{f.cleanup();}
});
