"use client";
import {useRef,useState} from 'react';
import {Armchair,Check,ChevronDown,LayoutGrid,Minus,Plus,Users} from 'lucide-react';
import type {FloorLayout,FloorTable} from '@/lib/floor-plan';
import {AREA_LIMIT,TABLE_LIMIT,SEAT_LIMIT,batchNames,setupRoom} from '@/lib/floor-setup';
import {floorTableName} from '@/lib/floor-table-label';
import {areaLevel,floorLevels,levelName} from '@/lib/restaurant-map';
import {Modal} from './dashboard-ui';
import styles from './floor-setup-dialog.module.css';

type Props={
 en:boolean;layout:FloorLayout;initialArea:string;busy:boolean;demo:boolean;error:string;
 onClose:()=>void;onEdit:()=>void;
 onApply:(layout:FloorLayout,areaId:string,save:boolean)=>void;
};
function Counter({label,value,onChange,min,max,en}:{label:string;value:string;onChange:(value:string)=>void;min:number;max:number;en:boolean}){
 const step=(by:number)=>onChange(String(Math.min(max,Math.max(min,(Number(value)||0)+by))));
 return <div className={styles.field}>
  <span>{label}</span>
  <div className={styles.counter}>
   <button type="button" disabled={Number(value)<=min} aria-label={`${en?'Decrease':'Disminuir'} ${label}`} onClick={()=>step(-1)}><Minus size={16}/></button>
   <input type="number" step="1" inputMode="numeric" required min={min} max={max} aria-label={label} value={value} onFocus={e=>e.currentTarget.select()} onChange={e=>onChange(e.target.value)}/>
   <button type="button" disabled={Number(value)>=max} aria-label={`${en?'Increase':'Aumentar'} ${label}`} onClick={()=>step(1)}><Plus size={16}/></button>
  </div>
 </div>;
}
export function FloorSetupDialog({layout,initialArea,en,busy,demo,error,onClose,onEdit,onApply}:Props){
 const say=(es:string,english:string)=>en?english:es;
 const levels=floorLevels(layout),remaining=TABLE_LIMIT-layout.tables.length;
 const roomDefaults=(id:string)=>{
  const room=layout.areas.find(a=>a.id===id);
  return {areaId:room?.id||'',name:room?.name||'',levelId:room?areaLevel(layout,room):levels[0].id,
   newLevel:'',quantity:remaining>0&&!layout.tables.some(t=>t.areaId===room?.id)?'1':'0',seats:'4',shape:'square' as FloorTable['shape'],prefix:''};
 };
 const [values,setValues]=useState(()=>roomDefaults(initialArea));
 const [notice,setNotice]=useState('');
 const input=useRef<HTMLInputElement>(null);
 const {areaId,name,levelId,quantity,seats,shape,prefix,newLevel}=values;
 const existing=layout.tables.filter(t=>t.areaId===areaId),count=Number(quantity),capacity=Number(seats);
 const validCount=Number.isInteger(count)&&quantity!==''&&count>=0&&count<=remaining;
 const validSeats=Number.isInteger(capacity)&&capacity>=1&&capacity<=SEAT_LIMIT;
 const additions=validCount&&count?batchNames(existing,count,prefix):[];
 const total=existing.reduce((n,t)=>n+t.seats,0)+(validSeats?additions.length*capacity:0);
 const edits=JSON.stringify(values)!==JSON.stringify(roomDefaults(areaId));
 const discard=()=>!edits||window.confirm(say('¿Descartar los cambios de este formulario?','Discard changes in this form?'));
 const close=()=>{if(!busy&&discard())onClose()};
 const update=(next:Partial<typeof values>)=>{setNotice('');onEdit();setValues(v=>({...v,...next}))};
 const selectRoom=(id:string)=>{if(discard()){update(roomDefaults(id));if(!id)requestAnimationFrame(()=>input.current?.focus())}};
 const shapes=[['square',say('Cuadrada','Square')],['round',say('Redonda','Round')],['rectangle',say('Rectangular','Rectangle')]] as const;
 function apply(save:boolean){
  if(busy)return;
  if(!name.trim()){setNotice(say('Escriba el nombre del área.','Enter an area name.'));input.current?.focus();return}
  if(!validCount||(!validSeats&&count)){setNotice(say(`Use de 0 a ${remaining} mesas y de 1 a 100 lugares por mesa.`,`Use 0–${remaining} tables and 1–100 seats per table.`));return}
  try{
   const next=setupRoom(layout,{areaId,name,levelId,newLevel:levelId==='+'?newLevel:undefined,quantity:count,seats:capacity,shape,prefix});
   setNotice('');onApply(next.layout,next.areaId,save);
  }catch(e){
   const code=(e as Error).message;
   setNotice(code==='ROOM_DUPLICATE'?say('Ya existe un área con ese nombre. Selecciónela en la lista.','That area already exists. Select it from the list.'):
    code==='LEVEL_NAME'?say('Elija un nombre distinto para el nivel.','Enter a unique level name.'):
    code==='ROOM_FULL'?say('No hay espacio libre para tantas mesas. Pruebe con menos o cree otra área.','There is not enough space. Add fewer tables or create another area.'):
    say('Revise el nombre del área y la cantidad de mesas.','Check the area name and table count.'));
  }
 }
 return <Modal title={say('Configurar mapa','Set up floor plan')} close={close}>
  <form className={styles.setup} translate="no" onSubmit={e=>{e.preventDefault();apply(false)}}>
   <fieldset disabled={busy}>
    {demo&&<p className={styles.hint}>{say('Ejemplo interactivo. Los cambios solo se ven aquí.','Interactive example. Changes stay in this example.')}</p>}
    {layout.areas.length>0?<div className={areaId?styles.switcher:styles.field}>
     <select aria-label={say('Área del restaurante','Restaurant area')} value={areaId} onChange={e=>selectRoom(e.target.value)}>
      {!areaId&&<option value="" disabled>{say('Nueva área','New area')}</option>}
      {layout.areas.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
     </select>
     {areaId&&<button type="button" className={styles.newRoom} disabled={layout.areas.length>=AREA_LIMIT} onClick={()=>selectRoom('')}><Plus size={17}/>{say('Nueva área','New area')}</button>}
    </div>:<p className={styles.hint}>{say('Empiece con un área. Después podrá agregar las demás desde este mismo mapa.','Start with one area. You can add more from this map at any time.')}</p>}
    <div className={styles.pair}>
     <label className={styles.field}>{say('Nombre del área','Area name')}
      <input ref={input} required maxLength={60} autoComplete="off" value={name} placeholder={say('Ej. Terraza','e.g. Patio')} onChange={e=>update({name:e.target.value})}/>
     </label>
     <label className={styles.field}>{say('Nivel','Level')}
      <select aria-label={say('Nivel','Level')} value={levelId} onChange={e=>update({levelId:e.target.value})}>{levels.map(l=><option key={l.id} value={l.id}>{levelName(l.name,en)}</option>)}
       {levels.length<10&&<option value="+">{say('+ Crear nivel','+ New level')}</option>}
      </select>
     </label>
    </div>
    {levelId==='+'&&<label className={styles.field}>{say('Nombre del nivel','Level name')}<input required maxLength={40} placeholder={say('Ej. Planta alta','e.g. Upstairs')} value={newLevel} onChange={e=>update({newLevel:e.target.value})}/></label>}
    <div className={styles.group}>
     <div className={styles.pair}>
      <Counter en={en} label={existing.length?say('Mesas a agregar','Tables to add'):say('Cantidad de mesas','Number of tables')} value={quantity} onChange={v=>update({quantity:v})} min={0} max={remaining}/>
      <Counter en={en} label={say('Lugares por mesa','Seats per table')} value={seats} onChange={v=>update({seats:v})} min={1} max={SEAT_LIMIT}/>
     </div>
     {existing.length>0&&<p className={styles.hint}>{say(`Ya hay ${existing.length} ${existing.length===1?'mesa':'mesas'}. Solo las nuevas usan esta capacidad y forma.`,`Existing tables (${existing.length}) keep their settings. Capacity and shape apply to new tables only.`)}</p>}
     {remaining===0&&<p className={styles.hint}>{say('El plano ya tiene 200 mesas.','The plan already has 200 tables.')}</p>}
     <div className={styles.field}><span>{say('Forma de la mesa','Table shape')}</span>
      <div className={styles.shapes} role="group" aria-label={say('Forma de la mesa','Table shape')}>{shapes.map(([key,text])=>
       <button type="button" key={key} aria-pressed={shape===key} onClick={()=>update({shape:key})}>
        <span className={styles[key]} aria-hidden="true"/>{text}</button>)}</div>
     </div>
     {count>0&&validCount&&<details className={styles.labels}><summary><ChevronDown size={16}/>{say('Nombres de mesas','Table names')}<strong>{[additions[0],...(additions.length>1?[additions.at(-1)!]:[])].map(n=>floorTableName(n,en)).join(' – ')}</strong></summary>
      <label className={styles.field}>{say('Prefijo opcional','Optional prefix')}<input maxLength={24} autoComplete="off" placeholder={say('Ej. Patio','e.g. Patio')} value={prefix} onChange={e=>update({prefix:e.target.value})}/></label>
      <p className={styles.hint}>{say('En el plano también puede cambiar el nombre de cada mesa.','You can also rename individual tables on the floor plan.')}</p>
     </details>}
    </div>
    <div className={styles.summary} role="status">
     <span><Armchair size={17}/>{existing.length+additions.length} {existing.length+additions.length===1?say('mesa','table'):say('mesas','tables')}</span>
     <span><Users size={17}/>{total} {total===1?say('lugar','seat'):say('lugares','seats')}</span>
    </div>
    <p className={styles.hint}>{say('Use el plano para mover mesas o agregar otra área. Al guardar, se actualiza también Configuración.','Use the map to move tables or add another area. Saving the floor plan also updates Settings.')}</p>
   </fieldset>
   <div className={styles.actions}>
    {(notice||error)&&<p role="alert">{notice||error}</p>}
    <button type="submit" className="secondary" disabled={busy}><LayoutGrid size={16}/>{say('Ver en el plano','View on map')}</button>
    <button type="button" className="primary" disabled={busy} onClick={e=>{if(e.currentTarget.form?.reportValidity())apply(true)}}><Check size={17}/>{busy?say('Guardando…','Saving…'):say('Guardar plano','Save floor plan')}</button>
   </div>
  </form>
 </Modal>
}
