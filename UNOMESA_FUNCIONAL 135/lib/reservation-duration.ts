import type {SupabaseClient} from '@supabase/supabase-js';
import type {FloorData} from './floor-plan';
import {validFloorDuration} from './restaurant-map';

export function reservationDurationText(minutes?:number|null){
 if(!minutes||!validFloorDuration(minutes))return '';
 const hours=Math.floor(minutes/60),rest=minutes%60;
 return [hours&&hours+' h',rest&&rest+' min'].filter(Boolean).join(' ');
}

/** Older bookings can have a duration only in the seating. The floor RPC includes adjacent dates. */
export async function readLegacyReservationDurations(client:SupabaseClient,restaurantId:string,
 events:{id:string;event_date:string}[],signal:AbortSignal){
 const requested=new Set(events.map(event=>event.id));
 const anchors:string[]=[];
 for(const day of [...new Set(events.map(event=>event.event_date))].sort()){
  if(!anchors.length||Date.parse(day)-Date.parse(anchors[anchors.length-1])>86400000)anchors.push(day);
 }
 const found:Record<string,number>={};
 let position=0;
 async function read(){
  while(position<anchors.length){
   signal.throwIfAborted();
   const day=anchors[position++];
   const result=await client.rpc('v2_floor_read',{p_restaurant_id:restaurantId,p_date:day}).abortSignal(signal);
   if(result.error)throw result.error;
   for(const seat of (result.data as FloorData).seatings){
    if(requested.has(seat.reservation_id)&&validFloorDuration(seat.duration_minutes))found[seat.reservation_id]=seat.duration_minutes;
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(2,anchors.length)},read));
 return found;
}
