"use client";
import {useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {saveFloorDuration} from '@/lib/floor-duration';
import {floorError,type FloorData} from '@/lib/floor-plan';
import {floorDefaultDuration,validFloorDuration} from '@/lib/restaurant-map';

type MinutesProps = {value:number; onChange:(minutes:number)=>void; en:boolean; disabled?:boolean};

export function FloorDurationInput({value,onChange,en,disabled,onBlur}:MinutesProps & {onBlur?:()=>void}){
 return <label>{en?'Duration (min)':'Duración (min)'}
  <input type="number" min={15} max={1440} step={1} required value={value||''}
   disabled={disabled} onChange={e=>onChange(Number(e.target.value))} onBlur={onBlur}/>
 </label>;
}

export function DefaultFloorDurationInput({restaurantId,date,data,value,onChange,onSaved,onBusy,en,disabled}:MinutesProps & {
 restaurantId:string; date:string; data:FloorData; onSaved:(data:FloorData)=>void; onBusy:(busy:boolean)=>void;
}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 const lock=useRef(false);
 async function remember(){
  if(disabled||lock.current||value===floorDefaultDuration(data.layout))return;
  if(!validFloorDuration(value)){setError(en?'Use 15–1,440 whole minutes.':'Use entre 15 y 1,440 minutos enteros.');return;}
  lock.current=true;setBusy(true);onBusy(true);setError('');
  try{onSaved(await saveFloorDuration(supabase,restaurantId,date,value));setSaved(true);}
  catch(e){setError(floorError(e,en));}finally{lock.current=false;setBusy(false);onBusy(false);}
 }
 return <div className="floorDurationField">
  <FloorDurationInput value={value} onChange={n=>{setSaved(false);setError('');onChange(n)}} en={en} disabled={disabled||busy} onBlur={()=>void remember()}/>
  <small role="status">{busy?(en?'Saving default…':'Guardando duración…'):saved?(en?'Saved for new reservations':'Guardada para nuevas reservas'):null}</small>
  {error&&<div className="floorWarning" role="alert">{error}<button type="button" className="secondary" disabled={disabled||busy} onClick={()=>void remember()}>{en?'Retry':'Reintentar'}</button></div>}
 </div>;
}
