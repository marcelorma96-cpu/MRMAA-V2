import {timingSafeEqual} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import {serverClients} from '@/lib/billing-server';
import {reconcileStore} from '@/lib/store-billing-server';
import {storeEnabled,storeMode} from '@/lib/store-verification';
import {runStoreReconciliation} from '@/lib/store-reconcile-worker';
import type {StoreProvider} from '@/lib/store-catalog';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=300;
export async function GET(req:NextRequest) {
 const expected=Buffer.from(process.env.CRON_SECRET||''),actual=Buffer.from(req.headers.get('authorization')?.replace(/^Bearer /,'')||'');
 if(!expected.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))return NextResponse.json({error:'Unauthorized'},{status:401});
 if(!storeEnabled('apple')&&!storeEnabled('google_play'))return NextResponse.json({checked:0,disabled:true});
 try {
  const {admin}=serverClients();
  const playFallback=storeEnabled('google_play') && storeMode('google_play')==='live' &&
    (!process.env.GOOGLE_PLAY_PUSH_AUDIENCE?.trim() || !process.env.GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT?.trim());
  const stores:{provider:StoreProvider,mode:'test'|'live',playFallback?:boolean}[]=(['apple','google_play'] as StoreProvider[])
    .filter(storeEnabled).map(provider=>({provider,mode:storeMode(provider),playFallback:provider==='google_play' && playFallback}));
  if(stores.some(store=>store.provider==='apple'))stores.push({provider:'apple',mode:'test'});
  const result=await runStoreReconciliation(admin,stores,(db,rid,provider,reference,mode)=>reconcileStore(db,rid,provider,reference,false,mode),Date.now()+240000);
  if(result.historical)console.info('[UnoMesa store reconcile] UM-AP-SANDBOX-HISTORY',{count:result.historical});
  if(result.queue_failed)console.error('[UnoMesa store reconcile] UM-QUEUE-WRITE',{count:result.queue_failed});
  return NextResponse.json({...result,playFallback},{status:result.failed||result.queue_failed?503:200,headers:{'Cache-Control':'no-store'}});
 }catch{console.error('[UnoMesa store reconcile] UM-QUEUE-READ-OR-CONFIG');return NextResponse.json({error:'Reconciliation unavailable'},{status:503});}
}
