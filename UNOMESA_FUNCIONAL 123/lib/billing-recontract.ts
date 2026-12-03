import { BillingError } from './billing-server';
import { verifyStore } from './store-verification';
import type { StoreProvider } from './store-catalog';

type Provider = StoreProvider | 'lemon_squeezy';
type Mode = 'live' | 'test';
type Source = {
 provider: Provider; mode: Mode; owner_id: string; external_subscription_id: string | null;
 external_customer_id: string | null; switch_started_at?: string | null; switch_released_at?: string | null; switch_armed_at?: string | null; switch_pending_at?: string | null;
};
export type MobileHandoff = {accountToken: string; switchStartedAt: string;resumed?: boolean};

function sourceInUse() {
 return new BillingError('Gestione la suscripción con el proveedor donde la contrató.',409,'STORE_OTHER_PROVIDER');
}

export async function requireManagementProvider(admin:any,rid:string,target:Provider,fallback?:Provider) {
 const origin=await admin.rpc('v2_management_provider',{p_restaurant:rid});
 if(origin.error && !['PGRST202','42883'].includes(origin.error.code))throw origin.error;
 const manager=origin.error ? fallback : origin.data;
 if(manager && manager!==target)throw sourceInUse();
}

// The only commercial mode migration still allowed is a legacy Play test
// subscription returning to live billing on the same Google Play account.
async function legacyPlayEnded(admin:any,rid:string,source:Source) {
 const external=source.external_subscription_id;
 const row=await admin.from('v2_store_purchases').select('purchase_reference,is_ended,verified_until')
  .eq('restaurant_id',rid).eq('provider','google_play').eq('mode','test').eq('external_id',external).maybeSingle();
 if(row.error)throw row.error;
 if(!row.data?.purchase_reference)return false;
 if(row.data.is_ended===true && Date.parse(row.data.verified_until)<Date.now()-60*86400000)return true;
 const identity=await admin.from('v2_store_identity').select('account_token').eq('restaurant_id',rid).maybeSingle();
 if(identity.error)throw identity.error;
 const token=identity.data?.account_token;
 if(!token)return false;
 const boundToken=async (mode:Mode,key:string)=>mode==='test' && key===external ? token : undefined;
 const proof=await verifyStore('google_play',row.data.purchase_reference,boundToken,'test');
 return proof.provider==='google_play' && proof.mode==='test' && proof.external===external && proof.accountToken===token &&
  proof.ended && !proof.active && Date.parse(proof.until)<=Date.now();
}

// This is called only from an authenticated owner's deliberate checkout, under
// the same database lease as the target provider's reservation.
export async function prepareProviderSwitch(
 admin:any,rid:string,owner:string,lease:string,target:Provider,mode:Mode,expected?:Source|null,attempt?:string
):Promise<MobileHandoff|undefined> {
 const current=await admin.from('v2_payment_accounts').select('*').eq('restaurant_id',rid).maybeSingle();
 if(current.error)throw current.error;
 const source=current.data as Source|null;
 if(expected!==undefined && (source?.provider!==expected?.provider || source?.mode!==expected?.mode ||
     source?.external_subscription_id!==expected?.external_subscription_id || source?.switch_started_at!==expected?.switch_started_at))
  throw new BillingError('La suscripción cambió. Actualice su estado.',409,'STORE_BUSY');
 if(!source)return;
 if(source.owner_id!==owner)throw sourceInUse();
 if(source.external_subscription_id && source.provider!==target)throw sourceInUse();
 // SQL 78 could leave an empty target after releasing the former paid source.
 // Only its actual merchant may start a new checkout. Already issued payments
 // reconcile via their original attempt, without opening a second sheet.
 if(!source.external_subscription_id && source.switch_started_at){
  await requireManagementProvider(admin,rid,target,source.provider);
 }else if(source.provider!==target)throw sourceInUse();
 const emptyTarget = !!source.switch_started_at && !source.external_subscription_id;
 const sameTarget=source.provider===target && (source.mode===mode || target==='apple');
 if(sameTarget && (!emptyTarget || target==='lemon_squeezy'))return;
 const endedLegacyPlay=source.provider==='google_play' && source.mode==='test' && !!source.external_subscription_id;
 if(mode!=='live' || (source.mode!=='live' && !endedLegacyPlay))throw sourceInUse();
 if(source.external_subscription_id) {
  if(!endedLegacyPlay || !await legacyPlayEnded(admin,rid,source))throw sourceInUse();
 } else if(!emptyTarget)throw sourceInUse();
 else if(source.provider!=='lemon_squeezy' && !source.switch_released_at &&
         (source.switch_pending_at || (source.switch_armed_at && source.provider!==target)))
  throw new BillingError('Hay un proceso de pago pendiente. Verifique la compra con el proveedor de origen.',409,'STORE_PENDING');
 const mobile=target!=='lemon_squeezy';
 if(mobile && !attempt)throw new Error('STORE_HANDOFF_ATTEMPT');
 const args={p_restaurant:rid,p_owner:owner,p_lease:lease,p_old_provider:source.provider,
  p_old_mode:source.mode,p_old_external:source.external_subscription_id,p_provider:target,p_mode:mode};
 const result=mobile ? await admin.rpc('v2_billing_switch_mobile',{...args,p_attempt:attempt})
  : await admin.rpc('v2_billing_switch_checkout',args);
 if(result.error){
  const reason=result.error.message;
  if(typeof reason==='string' && /PENDING|HOLD/.test(reason))throw new BillingError('Hay un proceso de pago pendiente. Verifique la compra con el proveedor de origen.',409,'STORE_PENDING');
  if(typeof reason==='string' && /TERMINAL|ENDED|SOURCE|SWITCH|BINDING/.test(reason))throw sourceInUse();
  throw result.error;
 }
 if(!mobile){
  if(result.data!==true)throw sourceInUse();
  return;
 }
 if(typeof result.data?.accountToken!=='string'||typeof result.data.switchStartedAt!=='string'||
    !Number.isFinite(Date.parse(result.data.switchStartedAt)))throw new Error('STORE_HANDOFF');
 return result.data as MobileHandoff;
}
