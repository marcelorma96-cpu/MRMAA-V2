import {floorTableScale, type FloorArea, type FloorLayout, type FloorTable} from './floor-plan';
import {floorTableName} from './floor-table-label';
import {areaLevel, areaPlacement, floorLevels, positionArea} from './restaurant-map';

export const AREA_LIMIT=20, TABLE_LIMIT=200, SEAT_LIMIT=100;
export const areaNameKey=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
export type TableBatch={quantity:number;seats:number;shape:FloorTable['shape'];prefix?:string};
export type RoomSetup=TableBatch & {areaId:string;name:string;levelId:string;newLevel?:string};
export type AreaChange={roomId:string;eventAreaId:string|null;oldName:string|null;name:string};

function radius(t:Pick<FloorTable,'shape'|'size'|'rotation'>):[number,number] {
 const scale=floorTableScale(t),long=t.shape==='rectangle'?96:75,short=t.shape==='rectangle'?65:75;
 return [Math.max(40,(t.rotation?short:long)*scale), (t.rotation?long:short)*scale+6];
}

/** Use a centered grid for a new room. Adding tables must never move older ones. */
function freeSpots(current:FloorTable[],count:number,shape:FloorTable['shape']){
 if(!count)return [];
 const occupied=current.map(t=>({x:t.x*10,y:t.y*6.5,r:radius(t)}));
 // First try a roomy grid. Keep names and IDs independent of placement.
 for(const size of [100,85,70,55,40]){
  const r=radius({shape,size,rotation:0});
  const maxCols=1+Math.floor(840/(2*r[0]+5)),maxRows=1+Math.floor(520/(2*r[1]+5));
  if(maxCols*maxRows<count)continue;
  const columns=Math.min(maxCols,Math.max(Math.ceil(count/maxRows),Math.ceil(Math.sqrt(count*1.3))));
  const rows=Math.ceil(count/columns);
  const spots:{x:number;y:number;size:number}[]=[];
  const accept=(x:number,y:number)=>{
   const fits=(a:{x:number;y:number},rx:number,ry:number)=>Math.abs(x-a.x)>=rx+r[0]||Math.abs(y-a.y)>=ry+r[1];
   if(occupied.every(a=>fits(a,...a.r))&&spots.every(a=>fits(a,r[0],r[1])))spots.push({x,y,size});
  };
  for(let j=0;j<rows;j++){
   const n=Math.min(columns,count-j*columns);
   for(let i=0;i<n;i++)accept(500+(i-(n-1)/2)*Math.min(305,840/Math.max(1,columns-1)),325+(j-(rows-1)/2)*Math.min(205,520/Math.max(1,rows-1)));
  }
  if(spots.length<count){
   spots.length=0;
   for(let j=0;j<maxRows&&spots.length<count;j++)for(let i=0;i<maxCols&&spots.length<count;i++)
    accept(80+840*i/(maxCols-1),65+520*j/(maxRows-1));
  }
  if(spots.length===count)return spots.map(p=>({x:+(p.x/10).toFixed(2),y:+(p.y/6.5).toFixed(2),size:p.size}));
 }
 // Never stack tables on a position already in use, even in a very dense room.
 throw Error('ROOM_FULL');
}

export function batchNames(tables:FloorTable[],quantity:number,prefix=''){
 const key=(name:string)=>floorTableName(name.trim()).toUpperCase();
 const used=new Set(tables.map(t=>key(t.name)));
 const names:string[]=[];
 const base=prefix.trim()||'M';
 if(!Number.isInteger(quantity)||quantity<0||quantity>TABLE_LIMIT||base.length>24)throw Error('FLOOR_LAYOUT');
 for(let n=1;names.length<quantity;n++){
  const name=base+n;
  if(!used.has(key(name))){names.push(name);used.add(key(name))}
 }
 return names;
}

export function addFloorTables(layout:FloorLayout,areaId:string,batch:TableBatch,uid=()=>crypto.randomUUID() as string):FloorLayout{
 const {quantity,seats,shape,prefix}=batch;
 if(!layout.areas.some(a=>a.id===areaId)||!Number.isInteger(quantity)||quantity<0||quantity>TABLE_LIMIT-layout.tables.length||
  (quantity&&(!Number.isInteger(seats)||seats<1||seats>SEAT_LIMIT||!['round','square','rectangle'].includes(shape))))throw Error('FLOOR_LAYOUT');
 if(!quantity)return layout;
 const current=layout.tables.filter(t=>t.areaId===areaId);
 const names=batchNames(current,quantity,prefix);
 const spots=freeSpots(current,quantity,shape);
 const added:FloorTable[]=names.map((name,i)=>({id:uid(),areaId,name,seats,shape,rotation:0,...spots[i]}));
 return {...layout,tables:[...layout.tables,...added]};
}

/** All changes stay in the map draft until Save, including area names. */
export function setupRoom(layout:FloorLayout,input:RoomSetup,uid=()=>crypto.randomUUID() as string){
 const name=input.name.trim().replace(/\s+/g,' ');
 const old=layout.areas.find(a=>a.id===input.areaId);
 if(!name||name.length>60||(!old&&(input.areaId||layout.areas.length>=AREA_LIMIT)))throw Error('FLOOR_LAYOUT');
 if(layout.areas.some(a=>a.id!==old?.id&&areaNameKey(a.name)===areaNameKey(name)))throw Error('ROOM_DUPLICATE');
 let next=layout,levelId=input.levelId;
 const levels=floorLevels(layout);
 if(input.newLevel!==undefined){
  const label=input.newLevel.trim();
  if(levels.length>=10||!label||label.length>40||levels.some(l=>areaNameKey(l.name)===areaNameKey(label)))throw Error('LEVEL_NAME');
  levelId=uid();
  next={...layout,levels:[...levels,{id:levelId,name:label}]};
 }else if(!levels.some(l=>l.id===levelId))throw Error('LEVEL_NAME');
 const areaId=old?.id||uid();
 if(!old||areaLevel(layout,old)!==levelId){
  // Freeze generated positions before changing the number of rooms on a level.
  next={...next,areas:next.areas.map(a=>!a.placement&&layout.tables.some(t=>t.areaId===a.id)?
   {...a,placement:areaPlacement(layout,a)}:a)};
 }
 if(!old){
  next={...next,areas:[...next.areas,{id:areaId,name,levelId}]};
 }else{
  if(areaLevel(layout,old)!==levelId)next=positionArea(next,old.id,{levelId});
  if(old.name!==name)next={...next,areas:next.areas.map(a=>a.id===areaId?{...a,name}:a)};
 }
 next=addFloorTables(next,areaId,input,uid);
 return {layout:next,areaId};
}

/** Compare to the original revision, never to an asynchronously refreshed catalog. */
export function floorSetupChanges(original:FloorLayout,draft:FloorLayout){
 const changes:AreaChange[]=[];
 const areas=draft.areas.map((room):FloorArea=>{
  const before=original.areas.find(a=>a.id===room.id);
  if(before&&before.name===room.name)return room;
  if(before&&before.eventAreaId!==room.eventAreaId)throw Error('FLOOR_STALE');
  changes.push({roomId:room.id,eventAreaId:before?.eventAreaId||null,oldName:before?.name||null,name:room.name});
  return before?{...room,previousNames:[...new Set([...(room.previousNames||[]),before.name])]}:room;
 });
 return {changes,layout:{...draft,areas}};
}
