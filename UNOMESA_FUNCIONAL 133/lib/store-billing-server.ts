import { createHash, randomUUID } from 'node:crypto';
import { APIError, APIException, VerificationException } from '@apple/app-store-server-library';
import {assertBranchDowngrade} from "./branch-server";
import {branchCount} from "./branches";
import { NextRequest, NextResponse } from 'next/server';
import { BillingError, acquireBilling, releaseBilling, billingContext, requestBody, serverClients, strictRateLimit } from './billing-server';
import { STORE_CATALOG, selectedStoreProduct, storeReplacementMode, type StoreProvider } from './store-catalog';
import { claimedAppleToken, AppleChainConflict, appleVerifier, assertStoreCredentials, assertStoreEnabled, assertTestRestaurant, storeMode, verifyStore, verifiedAppleNotification, verifyGooglePush, type StoreBindingLookup, type AppleLegacyBindingLookup } from './store-verification';
import { readBoundedText } from './server-scale';
import { planFor } from './plans';
import { sessionTokenId } from './session-verification';
type StoreProofMode='test'|'live';
const archivedGoogle=(provider:string,row:any)=>provider==='google_play'&&row?.is_ended===true&&Date.parse(row.verified_until)<Date.now()-60*86400000;
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function storeProvider(value:unknown):StoreProvider {if(value!=='apple'&&value!=='google_play')throw new BillingError('Proveedor no válido.');return value;}
export async function storeAccount(admin:any,rid:string) {const a=await admin.from('v2_payment_accounts').select('*').eq('restaurant_id',rid).maybeSingle();if(a.error)throw a.error;return a.data;}
async function verifyStoredPurchase(admin:any,provider:StoreProvider,reference:string,appleMode?:StoreProofMode,appleCurrentBinding?:StoreBindingLookup,appleLegacyBinding?:AppleLegacyBindingLookup,deviceProof?:unknown) {
 return verifyStore(provider,reference,async(mode,external)=>{
  const purchase=await admin.from('v2_store_purchases').select('restaurant_id').eq('provider','google_play').eq('mode',mode).eq('external_id',external).maybeSingle();
  if(purchase.error)throw purchase.error;if(!purchase.data)return undefined;
  const identity=await admin.from('v2_store_identity').select('account_token').eq('restaurant_id',purchase.data.restaurant_id).maybeSingle();
  if(identity.error)throw identity.error;return identity.data?.account_token;
 },appleMode,appleCurrentBinding,appleLegacyBinding,deviceProof);
}
async function appleIdentity(admin:any,rid:string) {
 const result=await admin.from('v2_store_identity').select('account_token').eq('restaurant_id',rid).maybeSingle();
 if(result.error)throw result.error;
 return result.data?.account_token ?? null;
}

async function currentAppleOriginal(admin:any,rid:string,mode:StoreProofMode,account:any) {
 if(mode==='test') {
  const shadow=await admin.from('v2_apple_sandbox_accounts').select('external_subscription_id').eq('restaurant_id',rid).maybeSingle();
  if(shadow.error)throw shadow.error;
  if(shadow.data)return shadow.data.external_subscription_id as string;
 }
 return account?.provider==='apple' && account.mode===mode ? account.external_subscription_id as string|null : null;
}

async function currentAppleBinding(admin:any,rid:string,mode:StoreProofMode,original:string) {
 const account=await storeAccount(admin,rid);
 if(account && account.provider!=='apple')return undefined;
 if(await currentAppleOriginal(admin,rid,mode,account)!==original)return undefined;
 const purchase=await admin.from('v2_store_purchases').select('restaurant_id')
  .eq('restaurant_id',rid).eq('provider','apple').eq('mode',mode).eq('external_id',original).maybeSingle();
 if(purchase.error)throw purchase.error;
 if(purchase.data?.restaurant_id!==rid)return undefined;
 return (await appleIdentity(admin,rid)) ?? undefined;
}

// The current commercial/sandbox account or the last recorded commercial handoff
// identifies a candidate. A separate, immutable environment-specific purchase claim
// must identify this restaurant as well. Hints are never based on client IDs.
async function ownedAppleOriginal(admin:any,rid:string,owner:string,account:any,mode:StoreProofMode) {
 if(account && account.owner_id!==owner)return;
 let original=await currentAppleOriginal(admin,rid,mode,account);
 if(!original && mode==='live' && account && 'switch_started_at' in account){
  const archived=await admin.from('v2_billing_source_history').select('external_subscription_id')
   .eq('restaurant_id',rid).eq('owner_id',owner).eq('provider','apple').eq('mode',mode)
   .not('external_subscription_id','is',null).order('retired_at',{ascending:false}).limit(1).maybeSingle();
  if(archived.error)throw archived.error;
  original=archived.data?.external_subscription_id;
 }
 if(typeof original!=='string' || !/^\d{1,40}$/.test(original))return;
 const claim=await admin.from('v2_store_purchases').select('restaurant_id')
  .eq('restaurant_id',rid).eq('provider','apple').eq('mode',mode).eq('external_id',original).maybeSingle();
 if(claim.error)throw claim.error;
 return claim.data?.restaurant_id===rid ? original : undefined;
}

async function verifyAppleForRestaurant(admin:any,rid:string,reference:string,knownMode?:StoreProofMode,deviceProof?:unknown) {
 const token=await appleIdentity(admin,rid);
 return verifyStoredPurchase(admin,'apple',reference,knownMode,(mode,original)=>currentAppleBinding(admin,rid,mode,original),
  async(mode,original,signed)=>{
   if(!token || signed===token)return signed;
   const root=await admin.from('v2_restaurants').select('owner_id,billing_parent_id,access_status').eq('id',rid).single();
   if(root.error)throw root.error;
   if(!root.data?.owner_id || root.data.billing_parent_id || ['suspended','deleted'].includes(root.data.access_status))return;
   const account=await storeAccount(admin,rid);
   if(await ownedAppleOriginal(admin,rid,root.data.owner_id,account,mode)!==original)return;
   return claimedAppleToken(admin,rid,token,signed);
  },deviceProof);
}

// Build 37 compares BOTH values against locally verified StoreKit status. A missing
// hint remains a closed gate for unmatched identities. A failed lookup for an
// older Sandbox account must not interrupt an unrelated new production checkout.
async function applePreflightHints(admin:any,rid:string,owner:string,account:any) {
 const token=await appleIdentity(admin,rid);
 if(!token)return {};
 const originals:Partial<Record<StoreProofMode,string>>={};
 const transactions:Partial<Record<StoreProofMode,string>>={};
 await Promise.all((['live','test'] as const).map(async mode=>{
  const original=await ownedAppleOriginal(admin,rid,owner,account,mode);
  if(!original)return;
  let proof:VerifiedStorePurchase;
  try {
   proof=await verifyStoredPurchase(admin,'apple',original,mode,undefined,async(signedMode,signedOriginal,signed)=>{
    if(signedMode===mode && signedOriginal===original)return claimedAppleToken(admin,rid,token,signed);
   });
  }catch{return;}
  if(proof.mode!==mode || proof.external!==original || proof.accountToken!==token || !proof.active || proof.ended ||
     !(Date.parse(proof.until)>Date.now()) || !proof.currentTransactionId)return;
  originals[mode]=original;transactions[mode]=proof.currentTransactionId;
 }));
 return Object.keys(originals).length ? {appleBoundOriginals:originals,appleBoundTransactionIds:transactions} : {};
}

function appleProofResult(proof:Awaited<ReturnType<typeof verifyStore>>) {
 return {verified:true,provider:'apple' as const,mode:proof.mode,originalTransactionId:proof.external,productId:proof.product,plan:proof.plan,cycle:proof.cycle,
  ...(proof.mode==='test' && proof.active && !proof.ended && Date.parse(proof.until)>Date.now() &&
     proof.currentTransactionId && proof.submittedTransactionId!==proof.currentTransactionId
     ? {sandboxCurrentTransactionId:proof.currentTransactionId,finishSubmittedTransaction:false as const} : {}),
  ...(proof.finishSubmittedTransaction===false?{finishSubmittedTransaction:false}:{}),
  purchasedAt:proof.submittedTransactionId && proof.submittedTransactionId===proof.currentTransactionId ? handoffPurchaseTime(proof) : undefined,
  branches:proof.branches,scheduledProductId:proof.scheduledProductId,can_checkout:proof.ended,
  status:proof.active && !proof.ended && Date.parse(proof.until)>Date.now()?'active':'cancelled',ends_at:proof.until,
  // Only an explicit signed renewal preference can show a cancellation to the customer.
  cancel_at_period_end:proof.appleRenewalUnknown ? undefined : proof.cancel};
}

type OwnerBillingContext=Awaited<ReturnType<typeof billingContext>>;
type SessionProof = {
 verified: boolean; provider?: string; mode?: string; status?: string; originalTransactionId?: string; productId?: string; ends_at?: string;
 sandboxCurrentTransactionId?: string;
};

type SessionStage = 'DEVICE' | 'RECEIPT' | 'LOGIN' | 'SETUP' | 'ELIGIBILITY' | 'GRANT';
function pendingAppleSession<T extends SessionProof>(result:T, stage:SessionStage, databaseCode?:unknown) {
 const diagnostic = `UM-AP-SESSION-${stage}` as const;
 // Never log identifiers or Apple's receipt, including on signature/SQL failures.
 const safeCode = typeof databaseCode==='string' && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(databaseCode) ? databaseCode : undefined;
 if (safeCode) console.warn('[UnoMesa Apple verification]', diagnostic, safeCode);
 else console.warn('[UnoMesa Apple verification]', diagnostic);
 return {...result, sandboxAccessPending:true, sandboxAccessDiagnostic:diagnostic,
  ...(stage==='DEVICE'?{sandboxAccessReason:'device_update' as const}:{}),
  ...(stage==='SETUP'?{sandboxAccessReason:'access_setup' as const}:{})};
}

// These arguments come from the signed Apple result and the authenticated Supabase
// session. Never accept the tenant, original, tier, expiration or login from UI hints.
async function withAppleSessionAccess<T extends SessionProof>(req: NextRequest, context: OwnerBillingContext, result: T, deviceProof: unknown, reference: string) {
 if (!result.verified || result.provider !== 'apple' || result.mode !== 'test' || !result.originalTransactionId) return result;
 const {admin, restaurant, user} = context;
 if (result.status !== 'active' || !result.ends_at || !result.productId || !(Date.parse(result.ends_at) > Date.now())) {
  await endAppleSessionAccess(admin, restaurant.id, result.originalTransactionId);
  return result;
 }
 // StoreKit and Apple's status API may see a renewal or plan change at different
 // times. Ask the device for that exact current transaction, even if the SKU is
 // unchanged. A receipt from an earlier period cannot authorize the new period.
 if (result.sandboxCurrentTransactionId && result.sandboxCurrentTransactionId !== reference) {
  return pendingAppleSession(result,'RECEIPT');
 }
 if (typeof deviceProof !== 'string' || deviceProof.length === 0) {
  return pendingAppleSession(result,'DEVICE');
 }
 if (deviceProof.length > 24000) return pendingAppleSession(result,'RECEIPT');
 const bearer = req.headers?.get?.('authorization')?.match(/^Bearer (.+)$/)?.[1];
 const session = bearer && sessionTokenId(bearer);
 if (!session) return pendingAppleSession(result,'LOGIN');
 // A confirmed transaction stays restorable if authorizing the device temporarily fails.
 let signed;
 try {
  signed = await appleVerifier('test').verifyAndDecodeTransaction(deviceProof);
 } catch { return pendingAppleSession(result,'RECEIPT'); }
 const deviceFields = signed as typeof signed & {deviceVerification?: string; deviceVerificationNonce?: string};
 if (signed.environment !== 'Sandbox' || signed.originalTransactionId !== result.originalTransactionId ||
      signed.transactionId !== reference || signed.productId !== result.productId ||
      signed.type !== 'Auto-Renewable Subscription' || signed.inAppOwnershipType !== 'PURCHASED' ||
      signed.revocationDate != null || signed.isUpgraded === true || typeof deviceFields.deviceVerification !== 'string' ||
      !deviceFields.deviceVerification || typeof deviceFields.deviceVerificationNonce !== 'string' ||
      !deviceFields.deviceVerificationNonce) return pendingAppleSession(result,'RECEIPT');
 try {
  const granted = await admin.rpc('v2_apple_activate_session', {
   p_restaurant: restaurant.id, p_owner: user.id, p_session: session, p_original: result.originalTransactionId,
   p_product: result.productId, p_until: result.ends_at,
  });
  if (granted.error) {
   if (['PGRST202','42883'].includes(granted.error.code)) return pendingAppleSession(result,'SETUP');
   if (granted.error.message==='STORE_SESSION_INELIGIBLE') return pendingAppleSession(result,'ELIGIBILITY',granted.error.code);
   return pendingAppleSession(result,'GRANT',granted.error.code);
  }
  if (granted.data === null) return result; // The owner already has commercial access.
  if (typeof granted.data === 'string') {
   const deadline = Math.min(Date.parse(granted.data), Date.parse(result.ends_at));
   if (deadline > Date.now()) return {...result, sandboxAccessUntil: new Date(deadline).toISOString()};
  }
 } catch { /* The same signed transaction can be verified again on this device. */ }
 return pendingAppleSession(result,'GRANT');
}

async function endAppleSessionAccess(admin: OwnerBillingContext['admin'], restaurantId:string, original:string) {
 const ended = await admin.rpc('v2_apple_end_session_access', {p_restaurant: restaurantId, p_original: original});
 if (ended.error && !['PGRST202','42883'].includes(ended.error.code)) throw ended.error;
}

// Verify only a previously claimed Sandbox original. The current signed result
// may be newer than a shadow that stopped refreshing after a provider switch.
async function existingSandboxProof({admin,restaurant,user}:OwnerBillingContext,reference:string) {
 const rid=restaurant.id;
 if(!/^\d{1,40}$/.test(reference)||restaurant.owner_id!==user.id)return null;
 // Every intent is attributed to its owner only after v2_apple_prepare
 // confirms that the stable StoreKit account token belongs to that owner.
 const [token,witness,shadow]=await Promise.all([
  appleIdentity(admin,rid),
  admin.from('v2_apple_checkout_intents').select('owner_id').eq('restaurant_id',rid).eq('owner_id',user.id).maybeSingle(),
  admin.from('v2_apple_sandbox_accounts').select('external_subscription_id').eq('restaurant_id',rid).maybeSingle(),
 ]);
 if(witness.error)throw witness.error;
 if(shadow.error)throw shadow.error;
 const original=shadow.data?.external_subscription_id;
 if(!token || !witness.data || typeof original!=='string' || !/^\d{1,40}$/.test(original))return null;
 const claim=await admin.from('v2_store_purchases').select('restaurant_id').eq('restaurant_id',rid).eq('provider','apple').eq('mode','test').eq('external_id',original).maybeSingle();
 if(claim.error)throw claim.error;
 if(!claim.data)return null;
 let proof:VerifiedStorePurchase;
 try { proof=await verifyAppleForRestaurant(admin,rid,reference,'test'); }
 catch(error) {
  // An App Store transaction can share the phone with prior TestFlight history.
  // Only a receipt recognized in that same Sandbox can restore this session.
  if(error instanceof APIException && error.httpStatusCode===404 && error.apiError===APIError.TRANSACTION_ID_NOT_FOUND)return null;
  throw error;
 }
 if(proof.provider!=='apple' || proof.mode!=='test' || proof.external!==original || proof.accountToken!==token || proof.submittedTransactionId!==reference)throw bindingError('TOKEN');
 return proof;
}

// A previous test purchase can remain on this device after the commercial
// provider changes. This status check never takes a commercial billing lease.
async function readSandboxAfterProviderRelease(context:OwnerBillingContext,account:any,reference:string) {
 const {client,user,restaurant}=context;
 const empty={verified:false,reason:'no_subscription'} as const;
 if(account.owner_id!==user.id || !['lemon_squeezy','google_play'].includes(account.provider))return empty;
 async function providerReleased(){
  const source=await client.rpc('v2_billing_source',{p_restaurant:restaurant.id});
  if(source.error)throw source.error;
  return source.data?.provider===account.provider && (source.data.source_ended===true || (source.data.source_ended===undefined && source.data.can_switch_provider===true)) && !source.data.checkout_pending && !source.data.payment_pending;
 }
 if(!await providerReleased())return empty;
 const proof=await existingSandboxProof(context,reference);
 if(!proof)return empty;
 // Apple's network response may arrive after the owner re-subscribed.
 if(!await providerReleased())return empty;
 return {...appleProofResult(proof),finishSubmittedTransaction:false};
}

function otherProviderAfterPurchase() {
 return new BillingError('Otro proveedor ya gestiona este restaurante. Revise sus suscripciones en Apple y contacte a soporte antes de volver a pagar.',409,'STORE_PROVIDER_CHANGED');
}

function appleWriteError(error:{message?:string}|null,atPurchase:boolean,verifiedMode?:StoreProofMode):never {
 if(error?.message==='APPLE_CHECKOUT_PENDING')throw new BillingError('Hay una compra pendiente en Apple.',409,'STORE_APPLE_FIRST_PENDING');
 if(error?.message==='STORE_PROVIDER_CONFLICT' || error?.message==='STORE_ORIGINAL_PROVIDER') {
  if(atPurchase)throw otherProviderAfterPurchase();
  throw new BillingError('Gestione la suscripción con el proveedor donde la contrató.',409,'STORE_OTHER_PROVIDER');
 }
 if(error?.message==='STORE_ALREADY_CLAIMED')throw bindingError(verifiedMode==='test'?'CLAIM-TEST':'CLAIM');
 if(error?.message==='APPLE_ACCOUNT_TOKEN' || error?.message==='STORE_OWNER_CHANGED')throw identityError();
 throw new Error('STORE_WRITE');
}

function bindingError(source:'CLAIM'|'CLAIM-TEST'|'TOKEN') {
 const reference='UM-AP-'+source;
 console.warn('[UnoMesa Apple verification]',reference);
 const message=source==='CLAIM-TEST'
  ? 'Esta compra de prueba ya está vinculada a otro restaurante.'
  : 'No se pudo confirmar que esta compra corresponda a este restaurante.';
 return new BillingError(message+' '+reference,409,'STORE_ACCOUNT_MISMATCH');
}

function identityError() {
 return new BillingError('No se pudo confirmar la identidad de facturación de este restaurante. UM-AP-IDENTITY',409,'STORE_APPLE_IDENTITY');
}

function appleServiceError(cause:unknown) {
 let reference='UM-AP-VERIFY', code='STORE_UNAVAILABLE';
 if(cause instanceof APIException){
  if(cause.httpStatusCode===401 || cause.httpStatusCode===403){
   reference='UM-AP-AUTH';code='STORE_APPLE_SERVICE_AUTH';
  }else if(cause.httpStatusCode===404 && cause.apiError===APIError.TRANSACTION_ID_NOT_FOUND){
   reference='UM-AP-LOOKUP';code='STORE_APPLE_LOOKUP';
  }else reference='UM-AP-API';
 }else if(cause instanceof VerificationException)reference='UM-AP-SIGNATURE';
 else if((cause as {message?:string}|null)?.message==='STORE_WRITE')reference='UM-AP-WRITE';
 // Store responses may contain identifiers or authorization details. Report only
 // a fixed stage label, never the exception payload, receipt or restaurant.
 console.warn('[UnoMesa Apple verification]',reference);
 return new BillingError('No se pudo confirmar la compra con Apple. '+reference,503,code);
}

// The production and sandbox subscription groups have independent current
// originals. Only a verified production original may change operational access.
type AppleIntent={owner:string;attempt:string};
type VerifiedStorePurchase=Awaited<ReturnType<typeof verifyStore>>;
function handoffPurchaseTime(proof:VerifiedStorePurchase) {
 if(proof.provider!=='apple')return proof.purchasedAt;
 // Renewals of retired Apple subscriptions do not establish a new epoch.
 // Older signed originals may omit transactionReason.
 const initial=proof.submittedTransactionId===proof.external && proof.currentTransactionId===proof.external;
 return proof.applePurchaseAt ?? (initial?proof.purchasedAt:undefined);
}
async function authorizeHandoffReceipt(admin:any,rid:string,account:any,lease:string,proof:VerifiedStorePurchase) {
 if(!account?.switch_started_at || account.external_subscription_id || proof.mode!=='live')return;
 const purchased=handoffPurchaseTime(proof);
 if(!Number.isFinite(purchased))throw new Error('STORE_HANDOFF_PURCHASE');
 const checked=await admin.rpc('v2_billing_authorize_handoff_receipt',{p_restaurant:rid,p_lease:lease,
  p_provider:proof.provider,p_mode:proof.mode,p_external:proof.external,p_started_at:account.switch_started_at,
  p_purchase_at:new Date(purchased!).toISOString()});
 if(checked.error || checked.data!==true)throw new BillingError('El estado de la suscripción cambió. Restaure la compra.',409,'STORE_NEEDS_RESTORE');
}
function predatesHandoff(account:any,proof:VerifiedStorePurchase) {
 // Returning to the same store may legitimately reuse its original ID. A
 // previous epoch must never establish the first subscription of a new handoff.
 if(!account?.switch_started_at || proof.mode!=='live' || account.external_subscription_id===proof.external)return false;
 const cutoff=Date.parse(account.switch_started_at);
 if(!Number.isFinite(cutoff))return true;
 if(!account.external_subscription_id){
  if(!proof.active || Date.parse(proof.until)<=Date.now())return true;
  const purchase=handoffPurchaseTime(proof);
  return !Number.isFinite(purchase) || purchase!<cutoff;
 }
 return !Number.isFinite(proof.purchasedAt) || proof.purchasedAt!<cutoff;
}
async function releaseHandoff(admin:any,rid:string,userId:string,lease:string,provider:StoreProvider,epoch:string,attempt:string) {
 const result=await admin.rpc('v2_billing_release_handoff',{p_restaurant:rid,p_owner:userId,p_lease:lease,p_provider:provider,p_started_at:epoch,p_attempt:attempt});
 if(result.error)throw result.error;
 return result.data===true;
}
function isAppleAttempt(value:unknown):value is string {
 return typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
async function releaseAppleIntent(admin:any,rid:string,lease:string,intent:AppleIntent) {
 return admin.rpc('v2_apple_release_intent',{p_restaurant:rid,p_owner:intent.owner,p_lease:lease,p_attempt:intent.attempt});
}

// A durable first sheet remains neutral until Apple identifies the environment.
async function settleFirstAppleSheet(admin:any,rid:string,lease:string,token:string,proof:VerifiedStorePurchase) {
 if(!(proof.active && Date.parse(proof.until)>Date.now()) && !(proof.ended && Date.parse(proof.until)<=Date.now()))return;
 // select('*') also works on a database still on 76-83. Older installations
 // can restore existing subscriptions even before the first-sheet rollout.
 const held=await admin.from('v2_apple_checkout_intents').select('*').eq('restaurant_id',rid).maybeSingle();
 if(held.error)throw held.error;
 if(!['armed','pending'].includes(held.data?.first_sheet_state))return;
 let witness=proof.appleFirstPurchase;
 if(!witness && proof.submittedTransactionId!==proof.external){
  const original=await verifyAppleForRestaurant(admin,rid,proof.external,proof.mode);
  if(original.accountToken===token && original.external===proof.external)witness=original.appleFirstPurchase;
 }
 if(!witness || witness.product!==held.data.first_sheet_product)return;
 const settled=await admin.rpc('v2_apple_settle_first_sheet',{p_restaurant:rid,p_lease:lease,p_token:token,
  p_product:witness.product,p_purchase_at:new Date(witness.at).toISOString()});
 if(settled.error)throw settled.error;
}

// A previously verified sandbox period may have ended while the app was closed.
// Refresh only that exact existing test binding; this writes no commercial entitlement.
async function refreshEndedAppleSandbox(admin:any,rid:string,lease:string) {
 const saved=await admin.from('v2_apple_sandbox_accounts').select('external_subscription_id').eq('restaurant_id',rid).single();
 if(saved.error || !saved.data?.external_subscription_id)throw new Error('APPLE_SANDBOX_BINDING');
 const original=saved.data.external_subscription_id;
 const claim=await admin.from('v2_store_purchases').select('restaurant_id').eq('restaurant_id',rid)
  .eq('provider','apple').eq('mode','test').eq('external_id',original).maybeSingle();
 if(claim.error || !claim.data)throw identityError();
 const token=await appleIdentity(admin,rid);
 const proof=await verifyAppleForRestaurant(admin,rid,original,'test');
 if(proof.provider!=='apple' || proof.mode!=='test' || proof.external!==original || !token || proof.accountToken!==token)throw identityError();
 if(proof.active || !proof.ended || !(Date.parse(proof.until)<=Date.now()))
  throw new BillingError('Apple registra una compra pendiente o vigente. Revise su estado.',409,'STORE_PENDING');
 const updated=await applyAppleProof(admin,rid,lease,token,proof,false);
 if(updated.error || updated.data!==true)appleWriteError(updated.error,false,'test');
}

async function applyAppleProof(admin:any,rid:string,lease:string,token:string,proof:VerifiedStorePurchase,replace:boolean) {
 // StoreKit can deliver an active transaction before its renewal preference.
 // The SQL API requires a boolean. Under this lease, carry forward only the
 // preference for this exact restaurant, environment and original purchase.
 let cancel = proof.cancel;
 if (proof.appleRenewalUnknown) {
  cancel = false;
  if (proof.mode === 'test') {
   const shadow = await admin.from('v2_apple_sandbox_accounts').select('cancel_at_period_end')
    .eq('restaurant_id',rid).eq('external_subscription_id',proof.external).maybeSingle();
   if (shadow.error) throw shadow.error;
   cancel = shadow.data?.cancel_at_period_end === true;
  } else {
   const account = await storeAccount(admin,rid);
   if (account?.provider === 'apple' && account.mode === 'live' && account.external_subscription_id === proof.external) {
    const restaurant = await admin.from('v2_restaurants').select('billing_cancel_at_period_end').eq('id',rid).single();
    if (restaurant.error) throw restaurant.error;
    cancel = restaurant.data?.billing_cancel_at_period_end === true;
   }
  }
 }
 return admin.rpc('v2_apple_apply',{p_restaurant:rid,p_lease:lease,p_account_token:token,
  p_mode:proof.mode,p_external:proof.external,p_reference:proof.reference,p_product:proof.product,
  p_plan:proof.plan,p_cycle:proof.cycle,p_active:proof.active,p_until:proof.until,p_cancel:cancel,
  p_replace:replace,p_ended:proof.ended,p_capacity:proof.branches,p_scheduled_product:proof.scheduledProductId ?? null});
}

// A store sync enumerates receipts on one Apple account. It cannot attest that
// a different device has no unfinished payment. Both paths require the owner to confirm.
async function appleCheckoutRecovery(admin:any,rid:string,owner:string,body:any) {
 const inspect=body.action==='inspect_handoff';
 if(!inspect) {
  if(!isAppleAttempt(body.challenge) || body.confirmedNoPayment!==true ||
     !Array.isArray(body.references) || body.references.length>20 ||
     body.references.some((id:unknown)=>typeof id!=='string' || !/^\d{1,40}$/.test(id))) {
   throw new BillingError('Confirme el estado del intento antes de continuar.',400,'STORE_NEEDS_RESTORE');
  }
  if(body.evidence==='owner_checked_history') {
   if(body.confirmedHistoryChecked!==true || body.references.length!==0)
    throw new BillingError('Confirme la revisión del historial y las suscripciones en Apple.',400,'STORE_NEEDS_RESTORE');
  } else if(body.evidence!=='store_restore') {
   throw new BillingError('Seleccione cómo verificó el estado del pago.',400,'STORE_NEEDS_RESTORE');
  }
  if(body.references.length) {
   const token=await appleIdentity(admin,rid);
   if(!token)throw identityError();
   for(const reference of new Set<string>(body.references)) {
    // Reject current, pending, unsigned or foreign purchases. This check only reads
    // the signed status. Subscription restoration uses the regular verification path.
    const proof=await verifyStoredPurchase(admin,'apple',reference);
    if(proof.provider!=='apple' || proof.accountToken!==token || proof.submittedTransactionId!==reference)
     throw bindingError('TOKEN');
    const existing=await admin.from('v2_store_purchases').select('restaurant_id').eq('provider','apple')
     .eq('mode',proof.mode).eq('external_id',proof.external).maybeSingle();
    if(existing.error)throw existing.error;
    if(existing.data && existing.data.restaurant_id!==rid)throw bindingError(proof.mode==='test'?'CLAIM-TEST':'CLAIM');
    if(proof.active || !proof.ended || !(Date.parse(proof.until)<=Date.now()))
     throw new BillingError('Apple registra una compra pendiente o vigente. Restaure su suscripción.',409,'STORE_PENDING');
   }
  }
 }
 // Acquire only after Apple has responded. The SQL compares the entire set of
 // unresolved attempts with the original challenge while holding the restaurant lock.
 const lease=await acquireBilling(admin,rid,true);
 try {
  const args={p_restaurant:rid,p_owner:owner,p_lease:lease.lease_token,p_challenge:inspect?null:body.challenge,p_evidence:inspect?null:body.evidence};
  const recoveryRpc=body.firstAppleSheet===true?'v2_apple_recover_first_sheet':'v2_apple_abandon_checkout';
  let result=await admin.rpc(recoveryRpc,args);
  if(result.error?.message==='BILLING_RECOVERY_SANDBOX') {
   await refreshEndedAppleSandbox(admin,rid,lease.lease_token);
   result=await admin.rpc(recoveryRpc,args);
  }
  if(result.error) {
   if(result.error.message==='BILLING_RECOVERY_PENDING')
    throw new BillingError('Hay una compra o un cambio de plan pendiente. Verifique su estado.',409,'STORE_PENDING');
   if(result.error.message==='STORE_ACCESS')throw new BillingError('Solo el propietario puede gestionar esta suscripción.',403);
   if(result.error.message==='BILLING_RECOVERY_CHANGED' || result.error.message==='STORE_LOCK')
    throw new BillingError('El intento de compra cambió. Actualice su estado.',409,'STORE_BUSY');
   throw result.error;
  }
  if(inspect ? !isAppleAttempt(result.data?.challenge) || !result.data?.accountToken : result.data?.released!==true)
   throw new Error('STORE_RECOVERY');
  return result.data;
 } finally {await releaseBilling(admin,rid,lease.lease_token);}
}

type AppleCheckOptions={deviceProof?:unknown;intent?:AppleIntent;restoreOwner?:string;allowExpiredHistory?:boolean;resolveExpiredSandbox?:boolean;historicalAttempt?:AppleIntent};

async function endedSandboxHistory(admin:any,rid:string,endedAt:number|undefined,reason:string,options:AppleCheckOptions) {
 const result={verified:false as const,reason};
 if(!options.historicalAttempt || endedAt===undefined)return result;
 const {owner,attempt}=options.historicalAttempt;
 const saved=await admin.from('v2_apple_checkout_intents').select('first_sheet_state,first_sheet_started_at')
  .eq('restaurant_id',rid).eq('owner_id',owner).eq('attempt',attempt).maybeSingle();
 if(saved.error)throw saved.error;
 const startedAt=Date.parse(saved.data?.first_sheet_started_at);
 if(saved.data?.first_sheet_state!=='armed' || !(endedAt<startedAt && startedAt<=Date.now()))return result;
 // This receipt concluded before this exact authenticated attempt existed.
 // Keep the signed transaction timestamp and any other tenant's data private.
 return {...result,priorToCheckout:true as const};
}
// A prior sandbox receipt returned by StoreKit cannot settle a later checkout.
// A neutral read must not identify who (if anyone) claimed a different token.
async function unrelatedEndedSandboxHistory(admin:any,rid:string,proof:VerifiedStorePurchase,options:AppleCheckOptions) {
 const endedAt=proof.sandboxEndedAt;
 if(proof.mode!=='test' || endedAt===undefined || !options.allowExpiredHistory || options.intent)return false;
 const [account,sheet]=await Promise.all([
  storeAccount(admin,rid),
  admin.from('v2_apple_checkout_intents').select('*').eq('restaurant_id',rid).maybeSingle(),
 ]);
 if(sheet.error)throw sheet.error;
 const predates=(startedAt:string|undefined)=>{
  const start=Date.parse(startedAt??'');
  return endedAt<start && start<=Date.now();
 };
 if(account?.switch_started_at && !account.external_subscription_id && !predates(account.switch_started_at))return false;
 if(!sheet.data?.released_at && ['armed','pending'].includes(sheet.data?.first_sheet_state))
  return predates(sheet.data.first_sheet_started_at);
 return true;
}
// A signed transaction marker can change while the original stays claimed by
// another restaurant. An ended test receipt is a history entry only: returning
// it must never finish StoreKit, release a checkout, or transfer the original.
async function foreignSandboxHistory(admin:any,rid:string,original:string,endedAt:number|undefined,options:AppleCheckOptions) {
 const claim=await admin.from('v2_store_purchases').select('restaurant_id')
  .eq('provider','apple').eq('mode','test').eq('external_id',original).maybeSingle();
 if(claim.error)throw claim.error;
 if(!claim.data || claim.data.restaurant_id===rid)return;
 if(options.allowExpiredHistory && !options.intent && endedAt!==undefined){
  const account=await storeAccount(admin,rid);
  const open=account?.switch_started_at && !account.external_subscription_id;
  const epoch=Date.parse(account?.switch_started_at);
  if(!open || (endedAt<epoch && epoch<=Date.now()))
   return endedSandboxHistory(admin,rid,endedAt,'expired_foreign_sandbox_history',options);
 }
 throw bindingError('CLAIM-TEST');
}
async function checkExpiredSandbox(admin:any,rid:string,reference:string,original:string,account:any,endedAt:number,options:AppleCheckOptions) {
 const {intent,restoreOwner}=options;
 const explicit=!!(options.resolveExpiredSandbox && restoreOwner);
 const openHandoff=!!account?.switch_started_at && !account.external_subscription_id;
 // An old sandbox receipt can be redelivered while returning to Apple from
 // another provider. It proves nothing about the current checkout attempt.
 const epoch=Date.parse(account?.switch_started_at);
 const predates=openHandoff && account.provider==='apple' && account.mode==='live' && isAppleAttempt(account.switch_attempt) &&
  endedAt<epoch && epoch<=Date.now();
 if(!explicit && !(predates && options.allowExpiredHistory))return;
 const owner=restoreOwner ?? account?.owner_id;
 if(!owner || (account && (account.provider!=='apple' || account.owner_id!==owner)) || (openHandoff && !predates))throw identityError();
 const root=await admin.from('v2_restaurants').select('owner_id,billing_parent_id,access_status,lemon_subscription_id,stripe_subscription_id')
  .eq('id',rid).single();
 if(root.error)throw root.error;
 if(root.data?.owner_id!==owner || root.data.billing_parent_id || ['suspended','deleted'].includes(root.data.access_status) ||
    root.data.lemon_subscription_id || root.data.stripe_subscription_id)throw identityError();
 const current=await currentAppleOriginal(admin,rid,'test',account);
 const claim=await admin.from('v2_store_purchases').select('restaurant_id')
  .eq('provider','apple').eq('mode','test').eq('external_id',original).maybeSingle();
 if(claim.error)throw claim.error;
 if(current && current!==original){
  // StoreKit can redeliver this restaurant's own expired purchase after it
  // subscribed again with a new original. An explicit restore can skip it.
  if(explicit && !intent && !openHandoff && claim.data?.restaurant_id===rid)
   return {verified:false,reason:'superseded'};
  throw bindingError('CLAIM');
 }
 if((claim.data && claim.data.restaurant_id!==rid) || (current && !claim.data))throw bindingError('CLAIM');
 if(intent){
  const held=await admin.from('v2_apple_checkout_intents').select('expires_at,released_at')
   .eq('restaurant_id',rid).eq('owner_id',owner).eq('attempt',intent.attempt).maybeSingle();
  if(held.error)throw held.error;
  if(!held.data || held.data.released_at!==null || !(Date.parse(held.data.expires_at)>Date.now()))
   throw new BillingError('El intento de compra terminó. Restaure las compras para consultar el estado.',409,'STORE_NEEDS_RESTORE');
 }
 // A background lookup can ignore the historical reference but can never
 // finish a StoreKit transaction. Neither path touches an armed or pending hold.
 if(!explicit)return {verified:false,reason:'expired_before_binding'};
 return {verified:false,reason:'expired_sandbox_transaction',mode:'test',finishReference:reference};
}

// A sandbox history reset can remove the old original from Apple's lookup API.
// Require both existing records for this restaurant, a non-overlapping signed
// purchase and a distinct original. Never transfer a claim or change live billing.
async function priorSandboxPeriodElapsed(admin:any,rid:string,previous:string,proof:VerifiedStorePurchase) {
 const first=proof.appleFirstPurchase;
 if(proof.mode!=='test' || proof.provider!=='apple' || !first || previous===proof.external ||
    !Number.isFinite(first.at) || first.at<=0 || first.at>Date.now() ||
    !Number.isFinite(proof.purchasedAt) || proof.purchasedAt!<first.at || proof.purchasedAt!>Date.now())return false;
 const [shadow,claim]=await Promise.all([
  admin.from('v2_apple_sandbox_accounts').select('external_subscription_id,verified_until')
   .eq('restaurant_id',rid).eq('external_subscription_id',previous).maybeSingle(),
  admin.from('v2_store_purchases').select('restaurant_id,verified_until')
   .eq('restaurant_id',rid).eq('provider','apple').eq('mode','test').eq('external_id',previous).maybeSingle()
 ]);
 if(shadow.error || claim.error || shadow.data?.external_subscription_id!==previous || claim.data?.restaurant_id!==rid)return false;
 const end=Date.parse(shadow.data.verified_until);
 return Number.isFinite(end) && end===Date.parse(claim.data.verified_until) && end<=first.at;
}

// An expired, unclaimed test may arrive after an older sandbox original.
// Only the exact owner's checkout and an independently verified ended period
// can be settled. The SQL function also locks the lease and validates the time.
async function expiredNewSandboxSheet(admin:any,rid:string,lease:string,token:string,reference:string,
 proof:VerifiedStorePurchase,options:AppleCheckOptions) {
 const first=proof.appleFirstPurchase;
 if(proof.mode!=='test' || !proof.ended || proof.active || proof.sandboxEndedAt===undefined ||
    !first || !options.restoreOwner || proof.submittedTransactionId!==reference ||
    proof.sandboxEndedAt> Date.now() || proof.sandboxEndedAt<first.at)return;
 const previous=await currentAppleOriginal(admin,rid,'test',null);
 if(!previous || !await priorSandboxPeriodElapsed(admin,rid,previous,proof))return;
 const held=await admin.from('v2_apple_checkout_intents').select('*')
  .eq('restaurant_id',rid).eq('owner_id',options.restoreOwner).maybeSingle();
 const row=held.data;
 if(held.error || !row || row.released_at!==null || !['armed','pending'].includes(row.first_sheet_state) ||
    (options.intent && row.attempt!==options.intent.attempt) || first.product!==row.first_sheet_product ||
    !(Date.parse(row.first_sheet_started_at)<=first.at))return;
 // foreignSandboxHistory already rejected purchases claimed by another owner.
 const done=await admin.rpc('v2_apple_settle_first_sheet',{p_restaurant:rid,p_lease:lease,p_token:token,
   p_product:first.product,p_purchase_at:new Date(first.at).toISOString()});
 if(done.error || done.data!==true)throw new BillingError('Vuelve a verificar la compra.',503,'STORE_APPLE_SYNC_PENDING');
 return options.resolveExpiredSandbox
  ? {verified:false as const,reason:'expired_sandbox_transaction' as const,mode:'test' as const,finishReference:reference}
  : {verified:false as const,reason:'expired_before_binding' as const};
}

async function reconcileApple(admin:any,rid:string,reference:string,knownMode?:StoreProofMode,
 options:AppleCheckOptions={}) {
 const {intent,restoreOwner,allowExpiredHistory}=options;
 const lease=await acquireBilling(admin,rid,true);
 try {
  let proof:VerifiedStorePurchase;
  try {
   proof=await verifyAppleForRestaurant(admin,rid,reference,knownMode,options.deviceProof);
  } catch(error) {
   if(!(error instanceof AppleChainConflict) || error.submittedToken!==await appleIdentity(admin,rid))throw error;
   if(error.activeCurrentToken){
    const other=await admin.from('v2_store_identity').select('restaurant_id').eq('account_token',error.activeCurrentToken).maybeSingle();
    if(other.error)throw other.error;
    if(other.data?.restaurant_id && other.data.restaurant_id!==rid){
     const support=error.mode==='test'?'UM-AP-CHAIN-OTHER-TEST':'UM-AP-CHAIN-OTHER';
     throw new BillingError(`La suscripción vigente de Apple está vinculada a otro restaurante. (${support})`,409,'STORE_ACCOUNT_MISMATCH');
    }
   }
   if(!error.endedSubmittedToken)throw error;
   if(!knownMode && error.mode==='test' && error.sandboxEndedAt!==undefined){
    const foreign=await foreignSandboxHistory(admin,rid,error.original,error.sandboxEndedAt,options);
    if(foreign)return foreign;
   }
   const account=await storeAccount(admin,rid);
   if(error.sandboxEndedAt!==undefined){
    const historical=await checkExpiredSandbox(admin,rid,reference,error.original,account,error.sandboxEndedAt,options);
    if(historical)return historical;
   }
   if(!allowExpiredHistory)throw error;
   if((account && account.provider!=='apple') || (account?.switch_started_at && !account.external_subscription_id) ||
      await currentAppleOriginal(admin,rid,error.mode,account))throw error;
   return {verified:false,reason:'expired_before_binding'};
  }
  const token=await appleIdentity(admin,rid);
  if(!token)throw identityError();
  if(knownMode && knownMode!==proof.mode)throw new Error('APPLE_ENVIRONMENT');
  if(proof.accountToken!==token){
   if(!knownMode && await unrelatedEndedSandboxHistory(admin,rid,proof,options))
    return endedSandboxHistory(admin,rid,proof.sandboxEndedAt,'unrelated_ended_sandbox_history',options);
   throw bindingError('TOKEN');
  }
  if(!knownMode && proof.mode==='test'){
   const foreign=await foreignSandboxHistory(admin,rid,proof.external,proof.sandboxEndedAt,options);
   if(foreign)return foreign;
  }
  // For a released older provider, signed sandbox notifications may arrive
  // without updating the commercial row. Relinquish access on a verified end.
  if (knownMode==='test' && (!proof.active || proof.ended || Date.parse(proof.until)<=Date.now())) {
   await endAppleSessionAccess(admin, rid, proof.external);
  }
  const account=await storeAccount(admin,rid);
  if(proof.sandboxEndedAt!==undefined){
   if(!knownMode && !account){
    const expired=await expiredNewSandboxSheet(admin,rid,lease.lease_token,token,reference,proof,options);
    if(expired)return expired;
   }
   const historical=await checkExpiredSandbox(admin,rid,reference,proof.external,account,proof.sandboxEndedAt,options);
   if(historical){
    if(proof.ended && historical.reason!=='superseded')await settleFirstAppleSheet(admin,rid,lease.lease_token,token,proof);
    return historical;
   }
  }
  if(account && account.provider!=='apple'){
   // A verified live charge can surface after the customer discarded an
   // unconfirmed checkout. Inform its owner without changing commercial access.
   if(knownMode==='live' && account.switch_started_at){
    const chargedAt=proof.appleChargeAt ?? proof.applePurchaseAt;
    const notice=await admin.rpc('v2_record_late_apple_charge',{p_restaurant:rid,p_lease:lease.lease_token,p_token:token,
     p_original:proof.external,p_transaction:proof.currentTransactionId,p_purchase_at:chargedAt===undefined?null:new Date(chargedAt).toISOString(),
     p_ends_at:proof.until,p_ended:proof.ended});
    if(notice.error)throw notice.error;
    if(notice.data===true)return {verified:false,reason:'late_apple_charge_recorded'};
   }
   if(knownMode==='live' && account.mode==='live'){
    const held=await admin.from('v2_apple_checkout_intents').select('*').eq('restaurant_id',rid).maybeSingle();
    if(held.error)throw held.error;
    // Older schemas do not have the first-sheet protocol. Only that protocol
    // can record a first checkout explicitly released by the owner or support.
    if(held.data && 'first_sheet_state' in held.data){
     let first=proof.appleFirstPurchase;
     if(!first && proof.submittedTransactionId!==proof.external){
      const original=await verifyAppleForRestaurant(admin,rid,proof.external,'live');
      if(original.external===proof.external && original.accountToken===token)first=original.appleFirstPurchase;
     }
     const notice=await admin.rpc('v2_record_late_apple_first_charge',{
      p_restaurant:rid,p_lease:lease.lease_token,p_token:token,p_original:proof.external,p_transaction:proof.currentTransactionId,
      p_product:first?.product??null,p_first_at:first?new Date(first.at).toISOString():null,p_ends_at:proof.until,p_ended:proof.ended});
     if(notice.error)throw notice.error;
     if(notice.data===true)return {verified:false,reason:'late_apple_charge_recorded'};
    }
   }
   if(knownMode && account.switch_started_at)return {verified:false,reason:'superseded'};
   throw otherProviderAfterPurchase();
  }
  if(predatesHandoff(account,proof))return {verified:false,reason:'handoff_prior_epoch'};
  const previous=await currentAppleOriginal(admin,rid,proof.mode,account);
  let replace=false;
  if(previous && previous!==proof.external) {
   if(!proof.active || Date.parse(proof.until)<=Date.now())return {verified:false,reason:'superseded'};
   let old:VerifiedStorePurchase|undefined;
   try {
    old=await verifyAppleForRestaurant(admin,rid,previous,proof.mode);
   } catch(error) {
    if(!(error instanceof APIException) || error.httpStatusCode!==404 ||
       error.apiError!==APIError.TRANSACTION_ID_NOT_FOUND)throw error;
    if(proof.mode!=='test' || account || proof.ended ||
       !await priorSandboxPeriodElapsed(admin,rid,previous,proof)){
     console.warn('[UnoMesa Apple verification] UM-AP-PRIOR-LOOKUP');
     throw error;
    }
    console.info('[UnoMesa Apple verification] UM-AP-PRIOR-SANDBOX-ELAPSED');
   }
   if(old){
    if(old.external!==previous || old.accountToken!==token)throw identityError();
    if(!old.ended)throw new BillingError('Apple aún mantiene otra suscripción para este restaurante. UM-AP-OVERLAP',409,'STORE_APPLE_MULTIPLE_ACTIVE');
    if(!proof.purchasedAt || proof.purchasedAt<Date.parse(old.until))return {verified:false,reason:'superseded'};
   }
   replace=true;
  }
  if(!previous && (!proof.active || Date.parse(proof.until)<=Date.now())){
   if(proof.ended)await settleFirstAppleSheet(admin,rid,lease.lease_token,token,proof);
   return {verified:false,reason:'expired_before_binding'};
  }
  await authorizeHandoffReceipt(admin,rid,account,lease.lease_token,proof);
  const applied=await applyAppleProof(admin,rid,lease.lease_token,token,proof,replace);
  if(applied.error || applied.data!==true)appleWriteError(applied.error,true,proof.mode);
  try{
   await settleFirstAppleSheet(admin,rid,lease.lease_token,token,proof);
  }catch{
   // The signed plan is already persisted. A transient settlement failure keeps
   // other providers blocked. Restore or a later notification can clear the hold.
   console.warn('[UnoMesa Apple verification] UM-AP-FIRST-SETTLE');
  }
  // A signed sandbox transaction completes the TestFlight sheet but cannot
  // become the commercial provider. Recover its exact hold even if the app
  // was closed after Apple confirmed and the owner explicitly restores.
  const sandboxCheckout=proof.mode==='test' && account?.switch_started_at && !account.external_subscription_id;
  try{
   if(sandboxCheckout){
    const purchase=handoffPurchaseTime(proof);
    const attemptStarted=Date.parse(account.switch_attempt_opened_at);
    const attempt=account.switch_attempt;
    const authorized=intent ? intent.owner===account.owner_id && intent.attempt===attempt : restoreOwner===account.owner_id;
    if(authorized && attempt && proof.active && Date.parse(proof.until)>Date.now() && Number.isFinite(attemptStarted) &&
       purchase!==undefined && purchase>=attemptStarted){
     await admin.rpc('v2_billing_resolve_handoff',{p_restaurant:rid,p_owner:account.owner_id,p_lease:lease.lease_token,
      p_provider:'apple',p_started_at:account.switch_started_at,p_attempt:attempt});
    }
   }else if(intent)await releaseAppleIntent(admin,rid,lease.lease_token,intent);
  }catch{ /* The verified entitlement is durable; Restore can retry the release. */ }
  return appleProofResult(proof);
 } finally {await releaseBilling(admin,rid,lease.lease_token);}
}

// Shared by authenticated verification and signed notifications. Fetch current
// provider state UNDER the same restaurant lease: delivery order is irrelevant.
export async function reconcileStore(admin:any,rid:string,provider:StoreProvider,reference:string,claim=false,sourceMode?:StoreProofMode) {
 if(provider==='apple')return reconcileApple(admin,rid,reference,sourceMode);
 const lease=await acquireBilling(admin,rid);
 try {
  const account=await storeAccount(admin,rid);
  if(!claim && sourceMode && account?.switch_started_at && account.provider!==provider)return {verified:false,reason:'superseded'};
  if(!account||account.provider!==provider)throw new BillingError('Esta compra pertenece a otra cuenta o entorno.',409,'STORE_ACCOUNT_MISMATCH');
  if(sourceMode && sourceMode!==account.mode)return {verified:false,reason:'other_environment'};
  let proof:VerifiedStorePurchase;
  try {proof=await verifyStoredPurchase(admin,provider,reference);}
  catch(error) {
   if(error instanceof BillingError && error.code==='GOOGLE_CONFIRMED_ARCHIVE' && account.mode==='live') {
    const {confirmGoogleArchive}=await import('./google-archived');
    if(await confirmGoogleArchive(admin,rid,lease.lease_token,account,reference))
     return {verified:false,reason:'archived_expired',can_checkout:true};
   }
   throw error;
  }
  assertTestRestaurant(proof.mode,rid,provider);
  const id=await admin.from('v2_store_identity').select('account_token').eq('restaurant_id',rid).single();
  if(id.error && id.error.code!=='PGRST116')throw id.error;
  if(id.data?.account_token!==proof.accountToken||account.mode!==proof.mode)throw new BillingError('Esta compra pertenece a otra cuenta o entorno.',409,'STORE_ACCOUNT_MISMATCH');
  if(predatesHandoff(account,proof))return {verified:false,reason:'handoff_prior_epoch'};
  const old=account.external_subscription_id;
  let replace=false;
  if(old&&old!==proof.external){
   const resubscription=provider==='google_play'?proof.resubscription:undefined;
   if(!claim && proof.linked!==old&&!resubscription)return {verified:false,reason:'superseded'};
   if(resubscription&&(!proof.active||Date.parse(proof.until)<=Date.now()))return {verified:false,reason:'superseded'};
   const previous=await admin.from('v2_store_purchases').select('purchase_reference,product_id,is_ended,verified_until').eq('provider',provider).eq('mode',proof.mode).eq('external_id',old).eq('restaurant_id',rid).single();
   if(previous.error)throw previous.error;
   // Play explicitly identifies this predecessor as expired. Do not query an
   // expiredPurchaseToken: it can be older than Google's API retention window.
   const exactExpired=resubscription?.expired===old;
   if(exactExpired&&previous.data.product_id!==proof.product)throw new Error('GOOGLE_RESUBSCRIPTION_PRODUCT');
   const oldProof=exactExpired||archivedGoogle(provider,previous.data)?undefined:await verifyStoredPurchase(admin,provider,previous.data.purchase_reference);
   const oldEnded=exactExpired||archivedGoogle(provider,previous.data)||oldProof?.ended===true;
   if(resubscription){
    const oldUntil=Date.parse(oldProof?.until||previous.data.verified_until);
    // An earlier/lapsed purchase must never roll back a newer subscription,
    // including an explicit Restore. Account-only context needs chronology.
    if(!oldEnded||(!exactExpired&&(!Number.isFinite(oldUntil)||Date.parse(resubscription.startedAt)<oldUntil)))return {verified:false,reason:'superseded'};
   }
   if(!resubscription && proof.linked!==old && (!proof.active || Date.parse(proof.until)<=Date.now())){
    // Restore may return multiple historical tokens. An unrelated unpaid one
    // can only be the successor if Play dates it after the last contract ended.
    const oldUntil=Date.parse(oldProof?.until||previous.data.verified_until);
    if(!oldEnded || !Number.isFinite(oldUntil) || proof.purchasedAt===undefined || proof.purchasedAt<oldUntil)
     return {verified:false,reason:'superseded'};
   }
   if(proof.linked!==old && !oldEnded)throw new BillingError('Ya hay una suscripción activa. Gestione esa suscripción antes de contratar otra.',409);
   replace=true;
  }
  await authorizeHandoffReceipt(admin,rid,account,lease.lease_token,proof);
  const result=await admin.rpc('v2_store_apply',{p_restaurant:rid,p_lease:lease.lease_token,p_provider:provider,p_mode:proof.mode,p_external:proof.external,p_reference:proof.reference,p_product:proof.product,p_plan:proof.plan,p_cycle:proof.cycle,p_active:proof.active,p_until:proof.until,p_cancel:proof.cancel,p_replace:replace,p_ended:proof.ended});
  if(result.error||result.data!==true)throw new Error('STORE_APPLY');
  const capacity=await admin.rpc('v2_branch_apply_capacity',{p_root:rid,p_lease:lease.lease_token,p_provider:provider,p_external:proof.external,p_capacity:proof.branches||1});
  if(capacity.error)throw new Error('BRANCH_ENTITLEMENT_SYNC');
  // Google acknowledgement is retryable after the entitlement is safely saved.
  await proof.acknowledge?.();
  return {verified:true,provider,mode:proof.mode,purchasedAt:proof.purchasedAt,productId:proof.product,plan:proof.plan,cycle:proof.cycle,branches:proof.branches,scheduledProductId:proof.scheduledProductId,can_checkout:proof.ended,status:proof.active&&Date.parse(proof.until)>Date.now()?'active':'cancelled',ends_at:proof.until};
 } finally {await releaseBilling(admin,rid,lease.lease_token);}
}
export async function storeAction(req:NextRequest) {
 let appleRequest=false;
 try {
  const body=await requestBody(req, 32768),context=await billingContext(req,body.restaurant_id);
  const {admin,client,user,restaurant}=context;
  const checkingState=['catalog','identity','status'].includes(body.action);
  await strictRateLimit(req,checkingState ? 'billing:store-read' : 'billing:store-write',30,user.id);
  const provider=storeProvider(body.provider);
  appleRequest=provider==='apple';
  // Reading public product IDs does not purchase, bind or change a restaurant.
  // Keep this before payment configuration, exemptions and sandbox write gates.
  if(body.action==='catalog'){
   const count=branchCount(body.branches);
   if(provider==='apple'&&count>4)return json({products:[]});
   return json({products:STORE_CATALOG.filter(p=>p.branches===count).map(p=>({...p,productId:p[provider]}))});}
  // Limit new purchases only. Old receipts, notifications and restoration
  // must still be verifiable even after a package leaves the catalog.
  if(provider==='apple'&&body.action==='prepare'&&branchCount(body.branches)>4)
   return json({error:'Solo hay paquetes de una a cuatro sucursales en iOS.',code:'STORE_ITEM_UNAVAILABLE'},400);
  const mode=storeMode(provider);assertStoreEnabled(provider);
  if(provider==='apple' && body.action==='identity')return json({accountToken:await appleIdentity(admin,restaurant.id)});
  const firstSheetAction=({arm_first_apple:'arm',pending_first_apple:'pending',cancel_first_apple:'cancel'} as Record<string,string>)[body.action];
  if(provider==='apple' && firstSheetAction && typeof firstSheetAction==='string'){
   if(!isAppleAttempt(body.attempt))throw new BillingError('Operación no válida.');
   const lease=await acquireBilling(admin,restaurant.id,true);
   try{
    if(firstSheetAction==='arm'){
     const {requireManagementProvider}=await import('./billing-recontract');
     await requireManagementProvider(admin,restaurant.id,provider);
    }
    const updated=await admin.rpc('v2_apple_first_sheet',{p_restaurant:restaurant.id,p_owner:user.id,p_lease:lease.lease_token,
     p_attempt:body.attempt,p_action:firstSheetAction,p_product:null});
    if(updated.error)throw updated.error;
    return json({changed:updated.data===true});
   } finally{await releaseBilling(admin,restaurant.id,lease.lease_token);}
  }
  if(provider==='apple' && body.action==='release_intent') {
   if(!isAppleAttempt(body.attempt))throw new BillingError('Operación no válida.');
   const lease=await acquireBilling(admin,restaurant.id,provider==='apple');
   try {
    const released=await releaseAppleIntent(admin,restaurant.id,lease.lease_token,{owner:user.id,attempt:body.attempt});
    if(released.error)throw new Error('STORE_RELEASE_INTENT');
    return json({released:released.data===true});
   } finally {await releaseBilling(admin,restaurant.id,lease.lease_token);}
  }
  if(body.action==='inspect_handoff' || body.action==='abandon_handoff') {
   if(provider!=='apple' || mode!=='live')throw new BillingError('Operación no válida.');
   return json(await appleCheckoutRecovery(admin,restaurant.id,user.id,body));
  }
  if(['arm_handoff','pending_handoff','release_handoff'].includes(body.action)) {
   const epoch=body.switchStartedAt;
   if(typeof epoch!=='string'||epoch.length>50||!Number.isFinite(Date.parse(epoch))||!isAppleAttempt(body.attempt))
    throw new BillingError('Operación no válida.');
   const lease=await acquireBilling(admin,restaurant.id,provider==='apple');
   let finalGoogleReference:string|undefined;
   try {
    if(body.action==='release_handoff'){
     return json({released:await releaseHandoff(admin,restaurant.id,user.id,lease.lease_token,provider,epoch,body.attempt)});
    }
    if(body.action==='arm_handoff'){
     const {requireManagementProvider}=await import('./billing-recontract');
     await requireManagementProvider(admin,restaurant.id,provider);
    }
    const action=body.action==='arm_handoff'?'v2_billing_arm_handoff':'v2_billing_mark_handoff_pending';
    const result=await admin.rpc(action,{p_restaurant:restaurant.id,p_owner:user.id,p_lease:lease.lease_token,
     p_provider:provider,p_started_at:epoch,p_attempt:body.attempt});
    if(result.error || result.data!==true)throw new BillingError('El intento de compra cambió. Vuelva a abrir los planes.',409,'STORE_BUSY');
    if(provider==='google_play' && mode==='live' && body.action==='pending_handoff' && typeof body.reference==='string') {
     // New clients return the token only from the native checkout callback.
     // Missing or unverifiable references keep the existing protective hold.
     if(body.reference.length>4096||!body.reference||/\s/.test(body.reference))throw new BillingError('Compra no válida.');
     try {
      await verifyStoredPurchase(admin,provider,body.reference);
      finalGoogleReference=body.reference; // Play completed while the native callback was in transit.
     }
     catch(error) {
      if(!(error instanceof BillingError) || error.code!=='STORE_PENDING')throw error;
      const pending=error as BillingError & {googlePendingAccount?:string;googleMode?:string};
      if(pending.googleMode==='live' && pending.googlePendingAccount) {
       const binding=await admin.rpc('v2_google_bind_pending_reference',{p_restaurant:restaurant.id,p_owner:user.id,p_lease:lease.lease_token,
        p_epoch:epoch,p_attempt:body.attempt,p_account:pending.googlePendingAccount,p_reference:body.reference});
       if(binding.error)throw binding.error;
      }
     }
    }
    if(!finalGoogleReference)return json(body.action==='arm_handoff'?{armed:true}:{pending:true});
   } finally {await releaseBilling(admin,restaurant.id,lease.lease_token);}
   return json({...await reconcileStore(admin,restaurant.id,provider,finalGoogleReference,true,mode),pending:false});
  }
  if(provider==='google_play')assertTestRestaurant(mode,restaurant.id,provider);
  const exemption=await client.rpc('v2_billing_exempt',{p_restaurant:restaurant.id});if(exemption.error)throw exemption.error;if(exemption.data)throw new BillingError('Esta cuenta está exenta de pago.');
  const account=await storeAccount(admin,restaurant.id);
  const differentStore=!!account && (account.provider!==provider || (provider==='google_play' && account.mode!==mode));
  const switching=differentStore && body.action==='prepare' && mode==='live' &&
   (account.provider===provider || !account.external_subscription_id) &&
   ['live','test'].includes(account.mode) && account.owner_id===user.id && !!(account.external_subscription_id||account.switch_started_at);
  if(differentStore && !switching) {
   const restore=body.action==='verify' && body.attempt===undefined;
   if(provider==='apple' && (body.action==='status' || restore) && typeof body.reference==='string' && /^\d{1,40}$/.test(body.reference)){
    const result=await readSandboxAfterProviderRelease(context,account,body.reference);
    if(body.action==='status' || result.verified)
     return json(await withAppleSessionAccess(req,context,result,body.deviceProof,body.reference));
   }
   if(provider==='apple' && body.action==='verify')throw otherProviderAfterPurchase();
   throw new BillingError('Gestione la suscripción con el proveedor donde la contrató.',409,'STORE_OTHER_PROVIDER');
  }
  if(provider==='apple' && body.action==='status'){
   const token=await appleIdentity(admin,restaurant.id);
   if(body.reference!==undefined){
    if(typeof body.reference!=='string' || !/^\d{1,40}$/.test(body.reference))throw new BillingError('Compra no válida.');
    const historicalAttempt=isAppleAttempt(body.historicalAttempt)?{owner:user.id,attempt:body.historicalAttempt}:undefined;
    const result=await reconcileApple(admin,restaurant.id,body.reference,undefined,{deviceProof:body.deviceProof,allowExpiredHistory:true,historicalAttempt});
    return json({...await withAppleSessionAccess(req,context,result,body.deviceProof,body.reference),accountToken:token});
   }
   if(account?.mode==='live' && account.external_subscription_id)
    return json({...await reconcileApple(admin,restaurant.id,account.external_subscription_id,'live'),accountToken:token});
   return json({verified:false,reason:'no_subscription',accountToken:token});
  }
  if(body.action==='prepare') {
   // Provider timestamps can have whole-second precision; compare with this
   // request's server clock instead of the phone's local clock.
   const checkout = {checkoutStartedAt: Math.floor(Date.now() / 1000) * 1000, checkoutOwnerId: user.id};
   // Do not bind a restaurant or open the native payment sheet if the server
   // already knows it lacks the credentials needed to verify that purchase.
   assertStoreCredentials(provider,mode);
   const product=selectedStoreProduct(body.plan,body.cycle,body.branches);
   await assertBranchDowngrade(admin,restaurant.id,product.branches);
   let replacement:string|undefined;let replacementMode="immediate";
   const members=await admin.from('v2_members').select('user_id',{count:'exact',head:true}).eq('restaurant_id',restaurant.id).in('status',['activo','invitado']);
   if(members.error)throw members.error;if((members.count||0)>planFor(product.plan).users)throw new BillingError('El plan no admite todos los usuarios de su equipo.');
   if(!switching && provider==='apple' && body.reference!=null) {
    if(typeof body.reference!=='string' || !/^\d{1,40}$/.test(body.reference))throw new BillingError('Compra no válida.');
    const current=await reconcileApple(admin,restaurant.id,body.reference,undefined,{
     allowExpiredHistory:!!account?.switch_started_at && !account.external_subscription_id
    });
    if(current.verified && 'productId' in current && !current.can_checkout) {
     if(current.status!=='active')throw new BillingError('Resuelva el pago pendiente en la tienda antes de cambiar de paquete.',409);
     replacementMode=storeReplacementMode(provider,{product:current.productId,plan:current.plan,cycle:current.cycle,branches:current.branches},product);
     if(replacementMode==='current')throw new BillingError('Este ya es su paquete actual.',409);
     replacement=current.originalTransactionId;
    }
   }
   if(!switching && provider==='google_play' && account?.external_subscription_id) {
    const saved=await admin.from('v2_store_purchases').select('purchase_reference,is_ended,verified_until').eq('restaurant_id',restaurant.id).eq('provider',provider).eq('mode',mode).eq('external_id',account.external_subscription_id).single();if(saved.error)throw saved.error;
    const checked=archivedGoogle(provider,saved.data)?{can_checkout:true}:await reconcileStore(admin,restaurant.id,provider,saved.data.purchase_reference);
    if(!('can_checkout' in checked)||checked.can_checkout!==true){
     const proof=await verifyStoredPurchase(admin,provider,saved.data.purchase_reference,mode);
     if(!proof.active||Date.parse(proof.until)<=Date.now())throw new BillingError('Resuelva el pago pendiente en la tienda antes de cambiar de paquete.',409);
     replacementMode=storeReplacementMode(provider,proof,product);
     if(replacementMode==='current')throw new BillingError('Este ya es su paquete actual.',409);
     replacement=proof.reference;
    }
   }
   const lease=await acquireBilling(admin,restaurant.id,provider==='apple');
   try {
    const latest=await storeAccount(admin,restaurant.id);
    if(latest?.provider!==account?.provider || latest?.mode!==account?.mode ||
       latest?.external_subscription_id!==account?.external_subscription_id || latest?.switch_started_at!==account?.switch_started_at)
     throw new BillingError('La suscripción cambió. Actualice su estado.',409,'STORE_BUSY');
    const hints=provider==='apple' && body.appleOwnershipHints===true ? await applePreflightHints(admin,restaurant.id,user.id,latest) : {};
    const args={p_restaurant:restaurant.id,p_owner:user.id,p_lease:lease.lease_token};
    const handoff=switching || (!!account?.switch_started_at && !account.external_subscription_id);
    // Older clients cannot arm and release an individual Play sheet. Preserve their existing protocol.
    const firstPlay=!account && provider==='google_play' && mode==='live' && body.firstPlayAttempt===true;
    const attempt=provider==='apple'||handoff||firstPlay?randomUUID():undefined;
    if(!account && provider==='apple' && body.firstAppleSheet===true){
     const first=await admin.rpc('v2_apple_first_sheet',{...args,p_attempt:attempt,p_product:product.apple,p_action:'prepare'});
     if(first.error){
      if(['PGRST202','42883','42703'].includes(first.error.code))
       throw new BillingError('La configuración del primer pago de Apple está pendiente. UM-AP-FIRST-SETUP',503,'STORE_APPLE_FIRST_SETUP');
      throw first.error;
     }
     if(typeof first.data?.accountToken!=='string' || (first.data.firstAppleSheet!==true && first.data.restoreFirstApple!==true))
      throw new Error('STORE_PREPARE');
     return json({...checkout,...first.data,...hints,productId:product.apple,replacementMode,attempt});
    }
    if(firstPlay){
     const initial=await admin.rpc('v2_billing_first_google_attempt',{...args,p_attempt:attempt});
     if(initial.error?.message==='APPLE_CHECKOUT_PENDING')throw new BillingError('Hay una compra pendiente en Apple.',409,'STORE_APPLE_FIRST_PENDING');
     if(initial.error?.message==='BILLING_SOURCE_CHANGED')throw new BillingError('La suscripción cambió. Actualice su estado.',409,'STORE_BUSY');
     if(initial.error)throw initial.error;
     if(typeof initial.data?.accountToken!=='string'||!Number.isFinite(Date.parse(initial.data.switchStartedAt)))throw new Error('STORE_HANDOFF');
     return json({...checkout,...initial.data,productId:product[provider],basePlan:product.basePlan,replacementMode:'immediate',attempt});
    }
    if(handoff){
     const {prepareProviderSwitch}=await import('./billing-recontract');
     const reservation=await prepareProviderSwitch(admin,restaurant.id,user.id,lease.lease_token,provider,mode,account,attempt);
     if(!reservation)throw new BillingError('La suscripción cambió. Actualice su estado.',409,'STORE_BUSY');
     return json({...checkout,...reservation,...hints,productId:product[provider],basePlan:product.basePlan,replacementMode:'immediate',attempt});
    }
    const token=provider==='apple' ? await admin.rpc('v2_apple_open_intent',{...args,p_attempt:attempt})
     : await admin.rpc('v2_store_prepare',{...args,p_provider:provider,p_mode:mode});
    if(token.error || !token.data){if(provider==='apple')appleWriteError(token.error,false);throw token.error ?? new Error('STORE_PREPARE');}
    return json({...checkout,accountToken:token.data,...hints,productId:product[provider],basePlan:product.basePlan,replacement,replacementMode,attempt});
   }
   finally{await releaseBilling(admin,restaurant.id,lease.lease_token);}
  }
  if(body.action==='verify') {
   if(typeof body.reference!=='string'||body.reference.length>4096)throw new BillingError('Compra no válida.');
   if(provider==='apple') {
    if(body.resolveExpiredSandbox===true && body.attempt!==undefined && !isAppleAttempt(body.attempt))throw new BillingError('Operación no válida.');
    const intent=isAppleAttempt(body.attempt)?{owner:user.id,attempt:body.attempt}:undefined;
    const result=await reconcileApple(admin,restaurant.id,body.reference,undefined,{deviceProof:body.deviceProof,intent,restoreOwner:user.id,allowExpiredHistory:body.attempt===undefined,resolveExpiredSandbox:body.resolveExpiredSandbox===true});
    return json(await withAppleSessionAccess(req,context,result,body.deviceProof,body.reference));
   }
   return json(await reconcileStore(admin,restaurant.id,provider,body.reference,true));
  }
  throw new BillingError('Operación no válida.');
 }catch(e){
  if(e instanceof BillingError)return json({error:e.message,code:e.code},e.status);
  if((e as {message?:string})?.message==='APPLE_CHECKOUT_PENDING')
   return json({error:'Hay una compra pendiente en Apple.',code:'STORE_APPLE_FIRST_PENDING'},409);
  if((e as {message?:string})?.message==='STORE_ORIGINAL_PROVIDER')
   return json({error:'Gestione la suscripción con el proveedor donde la contrató.',code:'STORE_OTHER_PROVIDER'},409);
  if(appleRequest){
   const issue=appleServiceError(e);
   return json({error:issue.message,code:issue.code},issue.status);
  }
  return json({error:'No se pudo verificar la compra. Use Restaurar compras; no vuelva a pagar.',code:'STORE_UNAVAILABLE'},503);
 }
}
// Only a reference independently observed as pending for this restaurant can
// resolve a sheet later. A generic cancellation or a restored old token cannot.
async function googlePendingReference(admin:any,reference:string) {
 const key=createHash('sha256').update(reference).digest('hex');
 const row=await admin.from('v2_google_pending_references').select('restaurant_id,owner_id,epoch,attempt,purchase_reference').eq('reference_key',key).maybeSingle();
 if(row.error)throw row.error;
 return row.data?.purchase_reference===reference ? row.data : null;
}
async function settleGoogleCancellation(admin:any,reference:string,expectedRestaurant?:string) {
 const row=await googlePendingReference(admin,reference);
 if(!row || (expectedRestaurant && row.restaurant_id!==expectedRestaurant))return false;
 const lease=await acquireBilling(admin,row.restaurant_id);
 try {
  const account=await storeAccount(admin,row.restaurant_id);
  if(!account || account.provider!=='google_play' || account.mode!=='live' || account.owner_id!==row.owner_id
   || account.external_subscription_id || !account.switch_pending_at || Date.parse(account.switch_started_at)!==Date.parse(row.epoch))return false;
  const settled=await admin.rpc('v2_billing_resolve_handoff',{p_restaurant:row.restaurant_id,p_owner:row.owner_id,p_lease:lease.lease_token,
   p_provider:'google_play',p_started_at:row.epoch,p_attempt:row.attempt});
  if(settled.error)throw settled.error;
  return settled.data===true;
 } finally {await releaseBilling(admin,row.restaurant_id,lease.lease_token);}
}
export async function storeRefresh(req:NextRequest,input:any) {
 const {admin,restaurant,client,user}=input.context;await strictRateLimit(req,'billing:store-refresh',10,user.id);
 const exempt=await client.rpc('v2_billing_exempt',{p_restaurant:restaurant.id});if(exempt.error)throw exempt.error;if(exempt.data)return json({verified:false,reason:'exempt'});
 const account=await storeAccount(admin,restaurant.id),provider=storeProvider(account?.provider);
 if(provider==='apple' && account.mode==='test')return json({verified:false,reason:'no_subscription'});
 if(!account.external_subscription_id) {
  if(!account.switch_pending_at)return json({verified:false,reason:account.switch_started_at?'checkout_unverified':'no_subscription'});
  if(provider==='google_play' && account.switch_attempt) {
   const binding=await admin.from('v2_google_pending_references').select('purchase_reference').eq('restaurant_id',restaurant.id)
    .eq('epoch',account.switch_started_at).eq('attempt',account.switch_attempt).maybeSingle();
   if(binding.error)throw binding.error;
   if(binding.data) {
    try {return json(await reconcileStore(admin,restaurant.id,provider,binding.data.purchase_reference,false,account.mode));}
    catch(error) {
     if(error instanceof BillingError && error.code==='STORE_PURCHASE_CANCELLED') {
      const settled=await settleGoogleCancellation(admin,binding.data.purchase_reference,restaurant.id);
      return json({verified:false,reason:settled?'pending_purchase_cancelled':'checkout_unverified'});
     }
     if(!(error instanceof BillingError) || error.code!=='STORE_PENDING')throw error;
    }
   }
  }
  return json({verified:false,reason:'payment_pending'});
 }
 const saved=await admin.from('v2_store_purchases').select('purchase_reference,is_ended,verified_until').eq('restaurant_id',restaurant.id).eq('provider',provider).eq('mode',account.mode).eq('external_id',account.external_subscription_id).single();if(saved.error)throw saved.error;
 if(archivedGoogle(provider,saved.data))return json({verified:false,reason:'archived_expired'});
 return json(await reconcileStore(admin,restaurant.id,provider,saved.data.purchase_reference,false,account.mode));
}
export async function storeWebhook(req:NextRequest,provider:StoreProvider) {
 try {
  let reference:string,appleTransaction:string|undefined,appleSale=false,accountToken:string|undefined,sourceMode:StoreProofMode|undefined;
  if(provider==='apple') {
   const raw=JSON.parse(await readBoundedText(req,128000));const {notice,mode,verifier}=await verifiedAppleNotification(raw.signedPayload);sourceMode=mode;
   if(notice.notificationType==='TEST')return json({received:true});
   if(!notice.data?.signedTransactionInfo)return json({received:true});
   const tx=await verifier.verifyAndDecodeTransaction(notice.data.signedTransactionInfo);reference=tx.originalTransactionId!;appleTransaction=tx.transactionId;accountToken=tx.appAccountToken?.toLowerCase();
   appleSale=tx.transactionReason==='PURCHASE';
  }else{
   await verifyGooglePush(req.headers.get('authorization'));
   const raw=JSON.parse(await readBoundedText(req,128000));const data=JSON.parse(Buffer.from(raw.message?.data||'','base64').toString('utf8'));
   if(data.packageName!=='com.unomesa.android')throw new BillingError('Invalid package',400);
   if(data.testNotification){
    console.info('[UnoMesa Google Play] UM-GP-TEST-RECEIVED');
    return json({received:true});
   }
   reference=data.subscriptionNotification?.purchaseToken||data.voidedPurchaseNotification?.purchaseToken;
   if(!reference)return json({received:true});
   try {
    const proof=await verifyStoredPurchase(serverClients().admin,provider,reference);accountToken=proof.accountToken;sourceMode=proof.mode;
   } catch(error) {
    // Pub/Sub also delivers license-test events to the production endpoint.
    // The authenticated Play API has already identified this token as a test.
    if(error instanceof BillingError && error.code==='STORE_PLAY_TEST_PURCHASE'){
     return json({received:true,verified:false,reason:'other_environment'});
    }
    // Google confirmed this pending token never completed. It grants nothing;
    // an existing subscription stays bound to its own token and reconciliation.
    if(error instanceof BillingError && error.code==='STORE_PURCHASE_CANCELLED'){
     await settleGoogleCancellation(serverClients().admin,reference);
     return json({received:true,verified:false,reason:'pending_purchase_cancelled'});
    }
    throw error;
   }
  }
  if(!reference || (!accountToken && provider!=='apple'))throw new BillingError('Missing binding',400);
  const {admin}=serverClients();
  const identity=accountToken ? await admin.from('v2_store_identity').select('restaurant_id').eq('account_token',accountToken).maybeSingle() : null;
  if(identity?.error)throw identity.error;
  let restaurantId=identity?.data?.restaurant_id;
  if(provider==='apple' && !restaurantId){
   // Legacy renewals can omit their marker. Only the signed original and its
   // existing environment-specific claim may route the webhook to a restaurant.
   const claim=await admin.from('v2_store_purchases').select('restaurant_id')
    .eq('provider','apple').eq('mode',sourceMode).eq('external_id',reference).maybeSingle();
   if(claim.error)throw claim.error;
   restaurantId=claim.data?.restaurant_id;
  }
  if(!restaurantId)return json({received:true,unlinked:true});
  if(provider==='apple' && appleTransaction && appleTransaction!==reference){
   const source=await storeAccount(admin,restaurantId);
   if((source?.switch_started_at && !source.external_subscription_id && source.provider==='apple') ||
      (source && source.provider!=='apple' && sourceMode==='live' && appleSale))reference=appleTransaction;
  }
  // The lease rechecks current provider state, including out-of-app purchases.
  // Late notifications must not replace a newer entitlement.
  const result=await reconcileStore(admin,restaurantId,provider,reference,false,sourceMode);
  return json({received:true,...result});
 }catch(e){return json({error:'Notification verification unavailable'},e instanceof BillingError?e.status:503);}
}
export const storeAdapter={refresh:storeRefresh,
 checkout:async()=>json({error:'Use la tienda donde contrató su suscripción.'},409),
 change:async()=>json({error:'Gestione el plan en su tienda.'},409),resume:async()=>json({error:'Reactive el plan en su tienda.'},409),
 portal:async()=>json({error:'Abra Gestionar suscripción en Apple o Google Play.'},409),
 webhook:async()=>json({error:'Use el endpoint de notificaciones de la tienda.'},400),
 validateRedirect:()=>{throw new Error('Native store redirect prohibited');},
 canDelete:async(account:any)=>{
  if(!account.external_subscription_id)return false;
  try {const {admin}=serverClients();const row=await admin.from('v2_store_purchases').select('restaurant_id,purchase_reference,is_ended,verified_until').eq('provider',account.provider).eq('mode',account.mode).eq('external_id',account.external_subscription_id).single();if(row.error)return false;
   if(archivedGoogle(account.provider,row.data))return true;
   const provider=storeProvider(account.provider);
   const mode=provider==='apple'?account.mode:storeMode(provider);
   if(mode!==account.mode)return false;
   assertTestRestaurant(mode,row.data.restaurant_id,provider);
   const proof=await verifyStoredPurchase(admin,provider,row.data.purchase_reference,mode);
   return proof.mode===account.mode&&proof.external===account.external_subscription_id&&proof.cancel&&!proof.active&&Date.parse(proof.until)<=Date.now();
  }catch{return false;}
 }
};
