import { APIError, APIException } from '@apple/app-store-server-library';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StoreProvider } from './store-catalog';

export const STORE_RECHECK_MS = 6 * 60 * 60 * 1000;
const FAILURE_RETRY_MS = 10 * 60 * 1000;
export const PLAY_FALLBACK_MS = 60 * 60 * 1000;
type Store = { playFallback?:boolean; restaurantIds?:string[]; provider: StoreProvider; mode: 'test' | 'live' };
type Purchase = Store & { verified_until?:string; restaurant_id: string; external_id: string; purchase_reference: string; checked_at: string };

function interval(store:Store) {
  return store.provider==='google_play' && store.mode==='live' && store.playFallback ? PLAY_FALLBACK_MS : STORE_RECHECK_MS;
}

// Apple may discard old IDs after a Sandbox reset. Treat this as history ONLY
// when a different, newer Sandbox original is already recorded for the same tenant.
// Never end a plan, release a provider or turn a missing receipt into a verification.
async function obsoleteSandbox(admin:SupabaseClient, row:Purchase, cause:unknown) {
  if(row.provider!=='apple' || row.mode!=='test' || !(cause instanceof APIException) ||
    cause.httpStatusCode!==404 || cause.apiError!==APIError.TRANSACTION_ID_NOT_FOUND ||
    !row.external_id || !row.verified_until || !(Date.parse(row.verified_until)<=Date.now()))return false;
  const current=await admin.from('v2_apple_sandbox_accounts').select('external_subscription_id,verified_until')
    .eq('restaurant_id',row.restaurant_id).maybeSingle();
  return !current.error && !!current.data?.external_subscription_id &&
    current.data.external_subscription_id!==row.external_id &&
    Date.parse(current.data.verified_until)>Date.parse(row.verified_until);
}

/** Bounded concurrency; one unavailable provider must not hold up every tenant. */
export async function runStoreReconciliation(admin: SupabaseClient, stores: Store[],
  reconcile: (admin: SupabaseClient, restaurant: string, provider: StoreProvider, reference: string, mode:Store['mode']) => Promise<unknown>,
  deadline: number) {
  const batches: Purchase[][] = [];

  const recent = new Date(Date.now() - 60 * 86400000).toISOString();
  for (const store of stores) {
    const cutoff = new Date(Date.now() - interval(store)).toISOString();
    let query = admin.from('v2_store_purchases')
      .select('provider,mode,restaurant_id,external_id,purchase_reference,checked_at,verified_until')
      .eq('provider', store.provider).eq('mode', store.mode);
    if(store.restaurantIds)query=query.in('restaurant_id', store.restaurantIds);
    const due = await query.or('is_ended.eq.false,verified_until.gt.' + recent).lt('checked_at', cutoff)
      .order('checked_at').order('external_id').limit(Math.floor(100 / stores.length));
    if (due.error) throw new Error('RECONCILIATION_UNAVAILABLE');
    batches.push((due.data || []).map(row=>({...row,playFallback:store.playFallback})) as Purchase[]);
  }
  // Interleave providers so a slow queue cannot occupy every initial worker.
  const rows: Purchase[] = [];
  for (let i = 0; batches.some(batch => i < batch.length); i++) {
    for (const batch of batches) if (batch[i]) rows.push(batch[i]);
  }
  let next = 0, checked = 0, failed = 0, queueFailed = 0, historical = 0;
  async function worker() {
    while (next < rows.length && Date.now() < deadline) {
      const row = rows[next++];
      let success = false;
      try { await reconcile(admin, row.restaurant_id, row.provider, row.purchase_reference, row.mode); checked++; success = true; }
      catch (err) {
        if(await obsoleteSandbox(admin,row,err).catch(()=>false)){
          historical++;
          success=true; // return to the normal scan interval, never record a verified entitlement
        }else{
          failed++;
          const reason=err instanceof APIException ? 'store_http_'+Number(err.httpStatusCode)
            : err instanceof Error && err.message==='STORE_WRITE' ? 'write' : 'verification';
          console.warn('[UnoMesa store reconcile]',{provider:row.provider,mode:row.mode,reason});
        }
      }
      // An unchanged failed row is eligible again in 10 minutes, not six hours.
      // Compare-and-set preserves fresher verification by a webhook/owner request.
      const when = new Date(Date.now() - (success ? 0 : interval(row) - FAILURE_RETRY_MS)).toISOString();
      try {
      const saved = await admin.from('v2_store_purchases').update({ checked_at: when })
        .eq('provider', row.provider).eq('mode', row.mode).eq('external_id', row.external_id)
        .eq('checked_at', row.checked_at);
      if (saved.error) queueFailed++;
      } catch { queueFailed++; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker));
  return { checked, historical, failed, queue_failed: queueFailed, deferred: rows.length - next };
}
