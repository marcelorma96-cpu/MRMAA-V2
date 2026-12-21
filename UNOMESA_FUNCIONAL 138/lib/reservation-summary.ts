import type {SupabaseClient} from '@supabase/supabase-js';

type Filters = {p_restaurant_id:string; p_mode:string; p_date:string; p_from:string|null; p_to:string|null; p_search:object};

export async function readReservationSummary(client:SupabaseClient,filters:Filters,signal:AbortSignal){
 const result=await client.rpc('v2_reservation_search_summary',filters).abortSignal(signal);
 if(result.error)throw result.error;
 const row=Array.isArray(result.data)?result.data[0]:result.data;
 if(!row)throw new Error('No se pudo cargar el resumen.');
 return {reservations:Number(row.reservations),people:Number(row.people),deposits:Number(row.deposits)};
}
