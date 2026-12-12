"use client";
import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {readLegacyReservationDurations} from '@/lib/reservation-duration';
import type {Reservation} from '@/lib/types';

export function useLegacyReservationDurations(restaurantId:string,rows:Reservation[],version:string){
 const missing=JSON.stringify(rows.filter(r=>r.area_duration_minutes==null&&r.event_date).map(({id,event_date})=>({id,event_date})));
 const key=JSON.stringify([restaurantId,missing]);
 const [result,setResult]=useState<{key:string;minutes:Record<string,number>}|null>(null);
 useEffect(()=>{
  if(!restaurantId||missing==='[]')return;
  const controller=new AbortController();
  readLegacyReservationDurations(supabase,restaurantId,JSON.parse(missing),controller.signal)
   .then(minutes=>{if(!controller.signal.aborted)setResult({key,minutes})})
   .catch(()=>{/* Keep the list usable when an older installation cannot read seatings. */});
  return ()=>controller.abort();
 },[key,restaurantId,missing,version]);
 return result?.key===key?result.minutes:{};
}
