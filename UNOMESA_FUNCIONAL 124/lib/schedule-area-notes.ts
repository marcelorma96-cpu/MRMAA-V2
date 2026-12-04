import type {SupabaseClient} from '@supabase/supabase-js';
export type AreaInstruction={month:string;area:string;text:string};
export async function readScheduleAreaNotes(client:SupabaseClient,restaurant:string,from:string,to:string){
 const {data,error}=await client.rpc('v2_get_schedule_area_notes',{p_restaurant:restaurant,p_from:from,p_to:to});
 if(error)throw error;
 return (data??[]) as AreaInstruction[];
}
// Keep the selected dates consecutive within the printable column width.
export function scheduleDateBlocks(dates: string[]): string[][] {
  const blocks: string[][] = [];
  for (let start = 0; start < dates.length; start += 14) {
    blocks.push(dates.slice(start, start + 14));
  }
  return blocks;
}

export type PrintedAreaInstruction = { text: string; period?: string };
export function scheduleBlockInstructions(
  dates: string[], area: string, notesByAreaMonth: ReadonlyMap<string, string>, language: string,
): PrintedAreaInstruction[] {
  const months = [...new Set(dates.map(date => date.slice(0, 7)))];
  const notes = months.map(month => (notesByAreaMonth.get(area + '|' + month) ?? '').trim());
  if (notes.every(text => text === notes[0])) {
    return notes[0] ? [{ text: notes[0] }] : [];
  }
  const formatter = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-GT', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  return months.flatMap((month, i) => notes[i] ? [{
    text: notes[i], period: formatter.format(new Date(month + '-01T12:00:00Z')),
  }] : []);
}
