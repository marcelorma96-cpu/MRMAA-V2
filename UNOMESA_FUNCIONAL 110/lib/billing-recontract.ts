import { BillingError } from './billing-server';
import { confirmLemonEnded } from './billing-lemon-terminal';
import { claimedAppleToken, verifyStore } from './store-verification';
import type { StoreProvider } from './store-catalog';

type Provider = StoreProvider | 'lemon_squeezy';
type Mode = 'live' | 'test';
type Source = {
 provider: Provider; mode: Mode; owner_id: string; external_subscription_id: string | null;
 external_customer_id: string | null; switch_started_at?: string | null; switch_released_at?: string | null; switch_armed_at?: string | null; switch_pending_at?: string | null;
};
export type MobileHandoff = {accountToken: string; switchStartedAt: string;resumed?: boolean};

function sourceInUse() {
 return new BillingError('La suscripción aún se gestiona con su proveedor de origen. Actualice su estado antes de iniciar otra.',409,'STORE_OTHER_PROVIDER');
}

async function mobileEnded(admin:any,rid:string,source: Source,lease:string) {
 const provider = source.provider as StoreProvider;
 const external = source.external_subscription_id;
 const row = await admin.from('v2_store_purchases').select('purchase_reference,is_ended,verified_until')
  .eq('restaurant_id',rid).eq('provider',provider).eq('mode',source.mode).eq('external_id',external).maybeSingle();
 if(row.error)throw row.error;
 if(!row.data?.purchase_reference)return false;
 // Google drops expired tokens from its API after 60 days. Only an already
 // verified terminal record bound to the current restaurant can stand in.
 if(provider==='google_play' && row.data.is_ended===true && Date.parse(row.data.verified_until)<Date.now()-60*86400000)return true;
 const identity = await admin.from('v2_store_identity').select('account_token').eq('restaurant_id',rid).maybeSingle();
 if(identity.error)throw identity.error;
 const token=identity.data?.account_token;
 if(!token)return false;
 // A renewal can have a newer Apple account token than its original transaction.
 // Only the stored original already bound to this canonical source may use its current token.
 const boundToken=async (mode:Mode,key:string)=>mode===source.mode && key===external ? token : undefined;
 const legacyAppleToken=async (mode:Mode,key:string,signed:string|undefined)=>
  mode===source.mode && key===external ? claimedAppleToken(admin,rid,token,signed) : undefined;
 let proof;
 try {proof=await verifyStore(provider,row.data.purchase_reference,boundToken,source.mode,provider==='apple'?boundToken:undefined,provider==='apple'?legacyAppleToken:undefined);}
 catch(error) {
  if(provider==='google_play' && error instanceof BillingError && error.code==='GOOGLE_CONFIRMED_ARCHIVE'){
   const {confirmGoogleArchive}=await import('./google-archived');
   return confirmGoogleArchive(admin,rid,lease,source,row.data.purchase_reference);
  }
  throw error;
 }
 return proof.provider===provider && proof.mode===source.mode && proof.external===external && proof.accountToken===token &&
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
 const emptyTarget = !!source.switch_started_at && !source.external_subscription_id;
 const sameTarget=source.provider===target && (source.mode===mode || target==='apple');
 if(sameTarget && (!emptyTarget || target==='lemon_squeezy'))return;
 const endedLegacyPlay=source.provider==='google_play' && source.mode==='test' && !!source.external_subscription_id;
 if(source.owner_id!==owner || mode!=='live' || (source.mode!=='live' && !endedLegacyPlay))throw sourceInUse();
 if(source.external_subscription_id) {
  const ended=source.provider==='lemon_squeezy' ? await confirmLemonEnded(admin,rid,source)
   : (source.provider==='apple'||source.provider==='google_play') && await mobileEnded(admin,rid,source,lease);
  if(!ended)throw sourceInUse();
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
