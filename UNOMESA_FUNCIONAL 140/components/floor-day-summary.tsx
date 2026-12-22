"use client";
import {useState} from 'react';
import {useAppPreferences} from './app-preferences';
import {supabase} from '@/lib/supabase';
import {readReservationSummary} from '@/lib/reservation-summary';
import {useListQuery} from '@/lib/list-query';

type Summary=Awaited<ReturnType<typeof readReservationSummary>>;

export function FloorDaySummary({restaurantId,date,version,showPeople,showDeposits,sample}:{
 restaurantId:string;date:string;version:string;showPeople:boolean;showDeposits:boolean;sample?:Summary;
}){
 const {language,money}=useAppPreferences(),en=language==='en';
 const [liveTotals,setTotals]=useState<Summary|null>(null),[failed,setFailed]=useState(false);
 useListQuery({
  queryKey:sample?undefined:JSON.stringify([restaurantId,date]),version,blockInitialReveal:false,
  read:signal=>readReservationSummary(supabase,{p_restaurant_id:restaurantId,p_mode:'single',p_date:date,p_from:null,p_to:null,p_search:{}},signal),
  onData:row=>{setTotals(row);setFailed(false)},onError:()=>setFailed(true),onLoading:()=>{},
 });
 const totals=sample??liveTotals;
 return <div className="floorDaySummary" aria-label={en?'Day totals':'Totales del día'} aria-busy={!totals&&!failed}>
  <span>{en?'Day reservations':'Reservas del día'} <strong>{totals?.reservations??'—'}</strong></span>
  {showPeople&&<span>{en?'Guests':'Personas'} <strong>{totals?.people??'—'}</strong></span>}
  {showDeposits&&<span>{en?'Deposits':'Anticipos'} <strong>{totals?money(totals.deposits):'—'}</strong></span>}
  {failed&&<small role="status">{en?'Could not refresh totals':'No se pudieron actualizar los totales'}</small>}
 </div>;
}
