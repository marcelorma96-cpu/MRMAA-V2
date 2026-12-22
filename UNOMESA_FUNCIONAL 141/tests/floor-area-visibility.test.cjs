const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const root=path.resolve(__dirname,'..'),noop=()=>{},cache=new Map();
const FloorTouchContext=React.createContext({enabled:false,panel:null,open:noop,en:false});
let agendaProps;
// Render the real overview and its geometry; isolate navigation effects and the
// remote agenda's controls so these checks need no browser or production data.
const adapters={
 'components/floor-touch':{FloorTouchContext,FloorTouchPanel:({children})=>React.createElement(React.Fragment,null,children)},
 'components/map-navigation':{MapNavigation:()=>null,useMapNavigation:()=>({viewport:{current:null},bindings:{},zoom:1,hand:false,panning:false,wide:false,setHand:noop,frame:noop,focusElements:noop})},
 'components/floor-table-graphic':{FloorTableGraphic:()=>null},
 'components/overview-reservations':{OverviewReservations:props=>{agendaProps=props;return React.createElement('div',{'data-agenda-bookings':props.bookings.map(b=>b.reservation.id).join(',')});}}
};
function load(name){
 const relative=name.replace(/\\/g,'/').replace(/\.(tsx?|jsx?)$/,'');
 if(adapters[relative])return adapters[relative];
 if(cache.has(relative))return cache.get(relative).exports;
 const filename=['.ts','.tsx'].map(ext=>path.join(root,relative+ext)).find(file=>fs.existsSync(file));
 const module={exports:{}};cache.set(relative,module);
 const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(code,{module,exports:module.exports,Date,Intl,Set,Map,Number,JSON,Math,Error,require:id=>id.startsWith('@/')?load(id.slice(2)):id.startsWith('.')?load(path.relative(root,path.resolve(path.dirname(filename),id))):require(id)},{filename});
 return module.exports;
}
const {RestaurantOverview}=load('components/restaurant-overview');
const {areaPlacement}=load('lib/restaurant-map'),{floorPrintBookings}=load('lib/floor-print');
const day='2026-11-28';
function fixture(){
 const layout={areas:[
  {id:'legacy',name:'Área con mesas',eventAreaId:'catalog-legacy'},
  {id:'placed',name:'Área ubicada',eventAreaId:'catalog-placed',placement:{x:55,y:45,width:30,height:30}},
  {id:'hidden',name:'Área sin ubicar',eventAreaId:'catalog-hidden'}
 ],tables:[{id:'table-1',areaId:'legacy',name:'M1',seats:4,shape:'square',x:35,y:40,rotation:0}]};
 const reservations=[{id:'hidden-booking',client_name:'Reserva del área sin plano',phone:'',event_date:day,event_time:'13:00',guests:5,area:'Área sin ubicar',area_id:'catalog-hidden',area_ids:['catalog-hidden'],status:'confirmada'}];
 return {revision:7,layout,reservations,seatings:[]};
}
function inspect(data,overrides={},touch=false){
 let tree;agendaProps=undefined;
 const props={layout:data.layout,data,date:day,time:'13:00',duration:180,editing:false,busy:false,en:false,
  eventAreas:data.layout.areas.map(a=>({id:a.eventAreaId,name:a.name})),tableState:()=> 'free',
  onSelect:noop,onOpen:noop,onChange:noop,restaurantId:'fixture',demo:true,canEdit:true,preferences:{},refreshToken:0,timeFormat:'24h',onReservation:noop,...overrides};
 function Probe(){tree=RestaurantOverview(props);return tree;}
 const html=renderToStaticMarkup(React.createElement(FloorTouchContext.Provider,{value:{enabled:touch,panel:null,open:noop,en:false}},React.createElement(Probe)));
 const nodes=[];
 function walk(node){if(!node||typeof node!=='object')return;nodes.push(node);React.Children.forEach(node.props?.children,walk);}
 walk(tree);
 return {html,nodes,agenda:agendaProps};
}
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node&&typeof node==='object'?text(node.props?.children):'';
const printIds=view=>JSON.parse(view.nodes.find(node=>node.type==='svg'&&node.props['data-print-level']).props['data-print-areas']);
const plain=value=>JSON.parse(JSON.stringify(value));

test('desktop and touch maps hide only empty unplaced areas, keeping placed empty areas and legacy tables',()=>{
 const data=fixture(),before=JSON.stringify(data);
 for(const touch of [false,true]){
  const view=inspect(data,{},touch);
  for(const id of ['legacy','placed']){assert.match(view.html,new RegExp(`data-map-area="${id}"`));assert.match(view.html,new RegExp(`data-area-label="${id}"`));}
  assert.doesNotMatch(view.html,/data-(?:map-area|area-label)="hidden"/);
  assert.match(view.html,/data-overview-table="table-1"/);
  const picker=view.nodes.find(node=>node.type==='select'&&node.props['aria-label']==='Ir al área');
  if(touch){assert(picker);assert.doesNotMatch(text(picker),/Área sin ubicar/);assert.match(text(picker),/Área ubicada/);assert.match(text(picker),/Área con mesas/);}
  assert.doesNotMatch(view.html,/(?:NaN|Infinity)/);
 }
 assert.equal(JSON.stringify(data),before);
});

test('export uses the same visible map while retaining all level IDs for reservation print scope',()=>{
 const data=fixture(),before=JSON.stringify(data),view=inspect(data,{exportLevelId:'level-1'});
 assert.doesNotMatch(view.html,/data-(?:map-area|area-label)="hidden"|Área sin ubicar/);
 for(const id of ['legacy','placed'])assert.match(view.html,new RegExp(`data-area-label="${id}"`));
 assert.deepEqual(printIds(view),['legacy','placed','hidden']);
 assert.equal(view.agenda,undefined);
 assert.equal(JSON.stringify(data),before);
});

test('editor retains every area and can explicitly place an empty area without changing existing tables or records',()=>{
 const data=fixture(),before=JSON.stringify(data);let updated;
 const view=inspect(data,{editing:true,areaId:'hidden',onChange:value=>{updated=value;}},true);
 for(const id of ['legacy','placed','hidden'])assert.match(view.html,new RegExp(`data-map-area="${id}"`));
 const picker=view.nodes.find(node=>node.type==='select'&&node.props['aria-label']==='Seleccionar área');
 assert(picker);for(const area of data.layout.areas)assert(text(picker).includes(area.name));
 const place=view.nodes.find(node=>node.type==='button'&&text(node).trim()==='Ubicar área en el mapa');
 assert(place,'the selected unplaced area must have an explicit placement action');
 assert.equal(!!place.props.disabled,false);place.props.onClick();
 assert(updated?.areas.find(area=>area.id==='hidden').placement);
 assert.equal(updated.tables,data.layout.tables);
 assert.deepEqual(plain(updated.areas.filter(area=>area.id!=='hidden')),plain(data.layout.areas.filter(area=>area.id!=='hidden')));
 assert.equal(JSON.stringify(data),before);
 const placed=inspect({...data,layout:updated});assert.match(placed.html,/data-map-area="hidden"/);
});

test('hidden-map area reservations remain in the agenda and current-level printed reservation list',()=>{
 const data=fixture(),before=JSON.stringify(data),view=inspect(data);
 assert.equal(view.agenda.layout,data.layout);
 assert.deepEqual(Array.from(view.agenda.bookings,b=>b.reservation.id),['hidden-booking']);
 assert.deepEqual(Array.from(view.agenda.bookings[0].areaIds),['hidden']);
 assert.deepEqual(printIds(view),['legacy','placed','hidden']);
 const bookings=floorPrintBookings(data,day,[],printIds(view),false);
 assert.deepEqual(Array.from(bookings,b=>b.reservation.id),['hidden-booking']);
 assert.equal(JSON.stringify(data),before);
});

test('a level containing only unplaced empty areas renders a finite empty map and stays editable',()=>{
 const data=fixture();data.layout={areas:[data.layout.areas[2]],tables:[]};data.reservations=[];
 for(const props of [{},{exportLevelId:'level-1'}]){
  const view=inspect(data,props,true);
  assert.doesNotMatch(view.html,/data-map-area=|data-area-label=|Área sin ubicar|NaN|Infinity/);
  assert.deepEqual(printIds(view),['hidden']);
 }
 assert.match(inspect(data,{editing:true,areaId:'hidden'},true).html,/data-map-area="hidden"/);
});

test('adding the first table to an unplaced catalog area does not reflow legacy areas',()=>{
 const data=fixture(),before=JSON.stringify(data),positions=data.layout.areas.slice(0,2).map(area=>plain(areaPlacement(data.layout,area)));
 const next={...data.layout,tables:[...data.layout.tables,{...data.layout.tables[0],id:'new-table',areaId:'hidden'}]};
 assert.deepEqual(next.areas.slice(0,2).map(area=>plain(areaPlacement(next,area))),positions);
 assert.match(inspect({...data,layout:next}).html,/data-map-area="hidden"/);
 assert.equal(JSON.stringify(data),before);
});

test('a pending map date shows only the requested day in the agenda until its reservations arrive',()=>{
 const data=fixture(),selectedDate='2026-12-18';
 for(const touch of [false,true]){
  const waiting=inspect(data,{pending:true,date:'2026-12-16',selectedDate},touch);
  assert.equal(waiting.agenda,undefined);
  assert.match(waiting.html,/<time dateTime="2026-12-18">2026-12-18<\/time>/i);
  assert.doesNotMatch(waiting.html,/data-agenda-bookings/);
  const fresh=inspect({...data,reservations:data.reservations.map(r=>({...r,event_date:selectedDate}))},{date:selectedDate,selectedDate},touch);
  assert.equal(fresh.agenda.date,selectedDate);
  assert.equal(fresh.agenda.bookings[0].reservation.event_date,selectedDate);
 }
});
