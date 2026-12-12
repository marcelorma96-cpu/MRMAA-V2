import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { APIError, APIException, AppStoreServerAPIClient, Environment, SignedDataVerifier, Status, VerificationException, VerificationStatus, type LastTransactionsItem, type JWSTransactionDecodedPayload } from '@apple/app-store-server-library';
import { GoogleAuth, OAuth2Client } from 'google-auth-library';
import { BillingError } from './billing-server';
import { storeProduct, type StoreProof, type StoreProvider } from './store-catalog';
const configurationReferences:Record<string,string>={
 APPLE_BILLING_MODE:'UM-S01',STORE_TEST_RESTAURANT_IDS:'UM-S02',
 APPLE_PRIVATE_KEY:'UM-S03',APPLE_KEY_ID:'UM-S04',APPLE_ISSUER_ID:'UM-S05',APPLE_APP_ID:'UM-S06',
 GOOGLE_PLAY_BILLING_MODE:'UM-S07',GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:'UM-S08',
 GOOGLE_PLAY_PUSH_AUDIENCE:'UM-S09',GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT:'UM-S10',
};
function configurationError(name:string,reason:'missing'|'invalid'):never {
 const reference=configurationReferences[name]||'UM-S00';
 // Only constant setting names and diagnostic codes; never log values, keys,
 // restaurant IDs, purchase references, request bodies or authorization headers.
 console.error('[UnoMesa store configuration]',{reference,setting:configurationReferences[name]?name:'unknown',reason});
 throw new BillingError(`Compras de la tienda aún no configuradas. Código de soporte: ${reference}.`,503,'STORE_NOT_CONFIGURED');
}
export function setting(name:string) {const value=process.env[name];if(!value?.trim())configurationError(name,'missing');return value;}
type StoreMode = 'test' | 'live';
// Apple identifies the environment of each signed purchase. A deployment-wide
// sandbox mode would prevent legitimate new App Store customers from paying.
export function storeMode(provider:StoreProvider):StoreMode {
 if(provider==='apple') {
  const value=process.env.APPLE_BILLING_MODE?.trim();
  if(value && value!=='live')configurationError('APPLE_BILLING_MODE','invalid');
  return 'live';
 }
 const value=setting('GOOGLE_PLAY_BILLING_MODE').trim();
 if(value!=='test' && value!=='live')configurationError('GOOGLE_PLAY_BILLING_MODE','invalid');
 return value;
}
export function storeEnabled(provider:StoreProvider) {return process.env[provider==='apple'?'APPLE_BILLING_ENABLED':'GOOGLE_PLAY_BILLING_ENABLED']?.trim()==='true';}
export function assertStoreCredentials(provider:StoreProvider,mode:'test'|'live') {
 const names=provider==='apple'?['APPLE_PRIVATE_KEY','APPLE_KEY_ID','APPLE_ISSUER_ID',...(mode==='live'?['APPLE_APP_ID']:[])]:['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON'];
 for(const name of names)setting(name);
 if(provider==='apple'&&mode==='live'&&!/^[1-9]\d*$/.test(setting('APPLE_APP_ID').trim()))configurationError('APPLE_APP_ID','invalid');
}
export function assertStoreEnabled(provider:StoreProvider) {if(!storeEnabled(provider))throw new BillingError('Las compras en esta tienda todavía no están disponibles.',503,'STORE_DISABLED');}
export function assertTestRestaurant(mode:string,rid:string,provider?:StoreProvider) {
 if(mode!=='test' || provider==='apple')return;
 const id=rid.toLowerCase();
 if(!setting('STORE_TEST_RESTAURANT_IDS').split(',').some(value=>value.trim().toLowerCase()===id)){
  throw new BillingError('Las compras de prueba requieren un restaurante de pruebas autorizado.',403,'STORE_TEST_RESTAURANT');
 }
}
// Reuse the SDK's bounded-lifetime certificate validation between requests to
// this Vercel instance. Each transaction, notification and renewal is still verified.
const appleVerifiers: Partial<Record<StoreMode,{appId?: number; verifier: SignedDataVerifier}>> = {};
export function appleVerifier(mode=storeMode('apple')) {
 const appId = mode === 'live' ? Number(setting('APPLE_APP_ID')) : undefined;
 const cached = appleVerifiers[mode];
 if (cached && cached.appId === appId) return cached.verifier;
 const roots=['AppleRootCA-G3.cer','AppleRootCA-G2.cer'].map(f=>readFileSync(join(process.cwd(),'certificates',f)));
 const verifier = new SignedDataVerifier(roots,true,mode==='test'?Environment.SANDBOX:Environment.PRODUCTION,'com.unomesa.app',appId);
 appleVerifiers[mode] = {appId,verifier};
 return verifier;
}
// Both environments may deliver to the same URL. Only retry a fully signed
// notification whose app/environment identifiers failed the live verifier.
export async function verifiedAppleNotification(signedPayload:string) {
 const mode=storeMode('apple'), verifier=appleVerifier(mode);
 try {return {mode,verifier,notice:await verifier.verifyAndDecodeNotification(signedPayload)};}
 catch(error) {
  if(mode!=='live'||!(error instanceof VerificationException) ||
   ![VerificationStatus.INVALID_APP_IDENTIFIER,VerificationStatus.INVALID_ENVIRONMENT].includes(error.status))throw error;
  const sandbox=appleVerifier('test');
  return {mode:'test' as const,verifier:sandbox,notice:await sandbox.verifyAndDecodeNotification(signedPayload)};
 }
}
function appleTransactionClient(mode:StoreMode) {
 return new AppStoreServerAPIClient(setting('APPLE_PRIVATE_KEY').replace(/\\n/g,'\n'),setting('APPLE_KEY_ID'),
  setting('APPLE_ISSUER_ID'),'com.unomesa.app',mode==='test'?Environment.SANDBOX:Environment.PRODUCTION);
}

function appleStatusPending():never {
 throw new BillingError('Apple está actualizando el estado de la suscripción. Vuelva a consultar la compra.',503,'STORE_APPLE_SYNC_PENDING');
}

// The optional token is server-only. Restore/status may discard this obsolete
// reference only after matching it to the requesting restaurant's identity.
export class AppleChainConflict extends BillingError {
 constructor(readonly mode:StoreMode,readonly original:string,readonly submittedToken:string,
  readonly endedSubmittedToken?:string,readonly sandboxEndedAt?:number,readonly activeCurrentToken?:string) {
  const support=mode==='test'?'UM-AP-CHAIN-TEST':'UM-AP-CHAIN';
  super(`No se pudo confirmar que esta compra y la suscripción actual pertenezcan al mismo restaurante. (${support})`,409,'STORE_ACCOUNT_MISMATCH');
 }
}

function signedPeriodEnd(tx:JWSTransactionDecodedPayload,now:number) {
 const {purchaseDate,expiresDate,revocationDate}=tx;
 if(typeof purchaseDate!=='number' || !Number.isFinite(purchaseDate) || purchaseDate<=0 || purchaseDate>now ||
    typeof expiresDate!=='number' || !Number.isFinite(expiresDate) || expiresDate<purchaseDate)return;
 if(revocationDate!==undefined){
  if(typeof revocationDate!=='number' || !Number.isFinite(revocationDate) || revocationDate<purchaseDate || revocationDate>now)return;
  return Math.min(revocationDate,expiresDate);
 }
 if(expiresDate<=now)return expiresDate;
}

async function currentAppleStatus(verifier:SignedDataVerifier,original:string,items:LastTransactionsItem[]) {
 const unique=new Map(items.map(item=>[JSON.stringify([item.status,item.signedTransactionInfo,item.signedRenewalInfo]),item]));
 const rows=await Promise.all(Array.from(unique.values(),async item=>{
  const [tx,renewal]=await Promise.all([verifier.verifyAndDecodeTransaction(item.signedTransactionInfo!),
   verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo!)]);
  if(!tx.transactionId || !/^\d{1,40}$/.test(tx.transactionId) || tx.originalTransactionId!==original ||
     renewal.originalTransactionId!==original || tx.inAppOwnershipType!=='PURCHASED' ||
     tx.type!=='Auto-Renewable Subscription')throw new Error('APPLE_BINDING');
  return {item,tx:{...tx,transactionId:tx.transactionId,originalTransactionId:original,appAccountToken:tx.appAccountToken},renewal};
 }));
 if(rows.length===1)return rows[0];
 // A subscription group can return multiple last transactions. Only discard a
 // different, older period whose signed end or upgrade predates the newer one.
 if(rows.some(({tx})=>!Number.isFinite(tx.purchaseDate)))appleStatusPending();
 rows.sort((a,b)=>b.tx.purchaseDate!-a.tx.purchaseDate!);
 const [current,...older]=rows;
 const at=current.tx.purchaseDate!;
 if(at>Date.now())appleStatusPending();
 for(const {item,tx,renewal} of older) {
  if(tx.purchaseDate!>=at || tx.transactionId===current.tx.transactionId)appleStatusPending();
  const collecting=renewal.isInBillingRetryPeriod===true || (renewal.gracePeriodExpiresDate??0)>at ||
   item.status===Status.BILLING_GRACE_PERIOD || item.status===Status.BILLING_RETRY;
  const expired=item.status===Status.EXPIRED && Number.isFinite(tx.expiresDate) && tx.expiresDate!<=at;
  const revoked=item.status===Status.REVOKED && Number.isFinite(tx.revocationDate) && tx.revocationDate!<=at;
  if(collecting || !(expired || revoked || tx.isUpgraded===true))appleStatusPending();
 }
 return current;
}

// A mode supplied here comes only from an already verified notification or an
// environment-bound purchase in the database, never from a user request.
export async function verifyApple(reference:string,knownMode?:StoreMode,currentBinding?:StoreBindingLookup,legacyBinding?:AppleLegacyBindingLookup,deviceProof?:unknown):Promise<StoreProof> {
 if(!/^\d{1,40}$/.test(reference))throw new Error('APPLE_REFERENCE');
 let mode=knownMode ?? storeMode('apple');
 let api=appleTransactionClient(mode);
 let initial;
 let fromDevice=false;
 try {initial=await api.getTransactionInfo(reference);}
 catch(error) {
  // Before an app's first public release Apple can deny production API access
  // with HTTP 401, even with credentials valid for its TestFlight sandbox.
  // This only chooses which Apple endpoint to query for an unbound reference.
  // Its signed transaction, renewal, account token and environment are still verified below.
  if(knownMode || mode!=='live' || !(error instanceof APIException))throw error;
  const unknownTransaction=error.httpStatusCode===404 && error.apiError===APIError.TRANSACTION_ID_NOT_FOUND;
  if(!unknownTransaction && error.httpStatusCode!==401)throw error;
  mode='test';
  api=appleTransactionClient(mode);
  try { initial=await api.getTransactionInfo(reference); }
  catch(missing){
   if(!(missing instanceof APIException) || missing.httpStatusCode!==404 ||
      missing.apiError!==APIError.TRANSACTION_ID_NOT_FOUND)throw missing;
   console.warn('[UnoMesa Apple verification] UM-AP-CURRENT-LOOKUP');
   // StoreKit signs the same transaction. Never trust the device alone.
   // Apple must still provide signed status and renewal for this original.
   if(typeof deviceProof!=='string' || !deviceProof || deviceProof.length>24000)throw missing;
   initial={signedTransactionInfo:deviceProof};
   fromDevice=true;
  }
 }
 const verifier=appleVerifier(mode);
 const submitted=await verifier.verifyAndDecodeTransaction(initial.signedTransactionInfo!);
 if(submitted.transactionId!==reference || !submitted.originalTransactionId ||
    submitted.inAppOwnershipType!=='PURCHASED' || submitted.type!=='Auto-Renewable Subscription')throw new Error('APPLE_ORIGINAL');
 if(fromDevice && (mode!=='test' || submitted.environment!==Environment.SANDBOX ||
    !/^\d{1,40}$/.test(submitted.originalTransactionId) || !submitted.appAccountToken ||
    !submitted.productId || submitted.revocationDate!=null || submitted.isUpgraded===true ||
    !Number.isFinite(submitted.purchaseDate) || submitted.purchaseDate!>Date.now()))throw new Error('APPLE_DEVICE_TRANSACTION');
 // A known original comes from a bound account or an authenticated notification.
 // An interactive receipt is evidence only for the identity on that exact purchase.
 const boundOriginal=!!knownMode && reference===submitted.originalTransactionId;
 let states;
 try {
  states=await api.getAllSubscriptionStatuses(submitted.originalTransactionId);
 } catch(error) {
  if(!knownMode && error instanceof APIException && error.httpStatusCode===404 &&
     error.apiError===APIError.ORIGINAL_TRANSACTION_ID_NOT_FOUND_RETRYABLE)appleStatusPending();
  throw error;
 }
 if(!Array.isArray(states?.data))throw new Error('APPLE_STATE');
 const transactions=states.data.flatMap(group=>{
  if(!Array.isArray(group?.lastTransactions))throw new Error('APPLE_STATE');
  return group.lastTransactions;
 });
 const statuses=[Status.ACTIVE,Status.EXPIRED,Status.BILLING_RETRY,Status.BILLING_GRACE_PERIOD,Status.REVOKED];
 if(transactions.some(tx=>typeof tx?.originalTransactionId!=='string' || !/^\d{1,40}$/.test(tx.originalTransactionId) ||
    typeof tx.signedTransactionInfo!=='string' || !tx.signedTransactionInfo ||
    typeof tx.signedRenewalInfo!=='string' || !tx.signedRenewalInfo || !statuses.includes(tx.status!)))throw new Error('APPLE_STATE');
 const matches=transactions.filter(item=>item.originalTransactionId===submitted.originalTransactionId);
 if(!matches.length) {
  if(!knownMode)appleStatusPending();
  throw new Error('APPLE_STATE');
 }
 const {item,tx,renewal}=await currentAppleStatus(verifier,submitted.originalTransactionId,matches);
 if(fromDevice && (tx.transactionId!==reference || tx.appAccountToken?.toLowerCase()!==submitted.appAccountToken?.toLowerCase() ||
    tx.purchaseDate!==submitted.purchaseDate || tx.expiresDate!==submitted.expiresDate))appleStatusPending();
 if(tx.transactionId!==reference) {
  const submittedAt=submitted.purchaseDate, latestAt=tx.purchaseDate;
  if(typeof submittedAt!=='number'||!Number.isFinite(submittedAt)||typeof latestAt!=='number'||!Number.isFinite(latestAt))throw new Error('APPLE_CHRONOLOGY');
  // An upgrade can reach Get Transaction Info before Get All Subscription Statuses.
  // Transaction IDs and JWS signature timestamps do not establish purchase order.
  if(submittedAt>latestAt || (submittedAt===latestAt && reference!==submitted.originalTransactionId))appleStatusPending();
 } else {
  if(submitted.productId!==tx.productId)throw new Error('APPLE_PRODUCT');
  // Do not grant an outdated active copy of a transaction already shown as refunded or upgraded.
  if(submitted.revocationDate && !tx.revocationDate && item.status!==Status.REVOKED)appleStatusPending();
 }
 // StoreKit marks the old transaction as upgraded. An active status still pointing
 // to it is not evidence of the replacement product or its effective date.
 const activeStatus=item.status===Status.ACTIVE || item.status===Status.BILLING_GRACE_PERIOD;
 if((tx.isUpgraded || (tx.transactionId===reference && submitted.isUpgraded)) && activeStatus)appleStatusPending();
 const product=storeProduct('apple',tx.productId!);
 const periodEnd=item.status===Status.BILLING_GRACE_PERIOD ? renewal.gracePeriodExpiresDate : tx.expiresDate;
 if(!periodEnd || !Number.isFinite(periodEnd))throw new Error('APPLE_EXPIRY');
 // A refunded or revoked subscription stops at the actual revocation date.
 // A subsequent paid subscription may start before its former scheduled expiry.
 const until=tx.revocationDate ? Math.min(periodEnd,tx.revocationDate) : periodEnd;
 const now=Date.now();
 // At renewal, Apple can still report active before publishing the next period.
 // Preserve the verified state until the status and signed deadline agree.
 if(activeStatus && !tx.revocationDate && until<=now)appleStatusPending();
 const expired=item.status===Status.EXPIRED;
 // The status endpoint and the signed renewal are independently updated. A
 // stale expiration must not release a checkout during grace or collection.
 const recovering=renewal.isInBillingRetryPeriod===true || (renewal.gracePeriodExpiresDate??0)>now;
 if(expired && (until>now || recovering))appleStatusPending();
 const revokedAndEnded=item.status===Status.REVOKED && renewal.autoRenewStatus===0 && !recovering && until<=now;
 // Missing or rotated appAccountToken is never evidence for a first claim. Only the
 // restaurant already bound to this exact Apple original in the signed environment
 // may normalize matching legacy tokens on the submitted and current periods.
 const signedCurrent=tx.appAccountToken?.toLowerCase();
 const signedSubmitted=submitted.appAccountToken?.toLowerCase();
 const tokensMatch=signedSubmitted===signedCurrent;
 const historicalTokenChange=!boundOriginal && !tokensMatch;
 const newerPeriod=tx.transactionId!==reference && Number.isFinite(tx.purchaseDate) && Number.isFinite(submitted.purchaseDate) &&
  tx.purchaseDate!>submitted.purchaseDate! && tx.purchaseDate!<=now;
 const terminal=submitted.isUpgraded===true ||
  (Number.isFinite(submitted.revocationDate) && submitted.revocationDate!<=now) ||
  (Number.isFinite(submitted.expiresDate) && submitted.expiresDate!<=now);
 // A change in Apple Settings can omit the token on the new transaction.
 // Only a positively bound Sandbox chain may use an older, ended receipt from
 // that same restaurant to locate the replacement. Device access still needs
 // the replacement's own signed transaction.
 const sandboxReplacement=mode==='test' && historicalTokenChange && !!signedSubmitted && newerPeriod && terminal &&
  activeStatus && !tx.revocationDate && until>now;
 const binding=legacyBinding && (tokensMatch || boundOriginal || sandboxReplacement)
  ? await legacyBinding(mode,tx.originalTransactionId,signedCurrent) : undefined;
 const ownedSandboxReplacement=sandboxReplacement && binding===signedSubmitted;
 const effectiveToken=(tokensMatch || boundOriginal || ownedSandboxReplacement ? binding : undefined) ?? signedCurrent;
 if(!effectiveToken || (!tokensMatch && !boundOriginal && !ownedSandboxReplacement && (!signedSubmitted || !signedCurrent)))throw new Error('APPLE_BINDING');
 if(!signedCurrent && signedSubmitted && !ownedSandboxReplacement && (!legacyBinding || await legacyBinding(mode,tx.originalTransactionId,signedSubmitted)!==effectiveToken))
  throw new Error('APPLE_BINDING');
 const noRenewal=renewal.autoRenewStatus===0 && !recovering;
 const endedCurrent=expired && until<=now || revokedAndEnded && !!tx.revocationDate && tx.revocationDate<=now;
 // Only an exact, signed transaction whose own period and whole Sandbox chain
 // have ended may be cleared from StoreKit's unfinished queue on an explicit request.
 const samePeriod=tx.transactionId===reference && tokensMatch && tx.purchaseDate===submitted.purchaseDate;
 let sandboxEndedAt:number|undefined;
 if(mode==='test' && !boundOriginal && submitted.appAccountToken && (samePeriod || newerPeriod) && noRenewal && endedCurrent){
  const latestEnd=signedPeriodEnd(tx,now),submittedEnd=signedPeriodEnd(submitted,now);
  if(latestEnd!==undefined && submittedEnd!==undefined){
   storeProduct('apple',submitted.productId!);
   sandboxEndedAt=Math.max(latestEnd,submittedEnd);
  }
 }
 if(historicalTokenChange && !ownedSandboxReplacement) {
  // An account token can change on later renewals while the original history
  // keeps its old token. Reconcile an already-bound current subscription only.
  // Never use the old receipt to establish or transfer a restaurant's ownership.
  const existingToken=newerPeriod && terminal && currentBinding ? await currentBinding(mode,tx.originalTransactionId) : undefined;
  if(!existingToken || existingToken.toLowerCase()!==signedCurrent) {
   const submittedToken=submitted.appAccountToken!.toLowerCase();
   const endedToken=newerPeriod && terminal && endedCurrent && noRenewal ? submittedToken : undefined;
   const activeOther=newerPeriod && !tx.revocationDate && !tx.isUpgraded && until>now && activeStatus;
   throw new AppleChainConflict(mode,tx.originalTransactionId,submittedToken,endedToken,sandboxEndedAt,
    activeOther?signedCurrent:undefined);
  }
 }
 // A historical original can resolve to a newer paid period. Only the exact
 // signed transaction returned for this reference can prove a customer purchase.
 const applePurchaseAt=submitted.transactionReason==='PURCHASE' && !submitted.revocationDate &&
  tokensMatch &&
  typeof submitted.purchaseDate==='number' && Number.isFinite(submitted.purchaseDate) && submitted.purchaseDate<=now
  ? submitted.purchaseDate : undefined;
 // A charge warning may refer to either a new purchase or a new renewal on a
 // previously used original. This timestamp never authorizes a provider switch.
 const charged=tx.transactionReason==='PURCHASE' || tx.transactionReason==='RENEWAL' || tx.transactionId===tx.originalTransactionId;
 const firstPurchase = tokensMatch && signedSubmitted && signedSubmitted===effectiveToken &&
  (submitted.transactionReason==='PURCHASE' || (!submitted.transactionReason && submitted.transactionId===submitted.originalTransactionId)) &&
  typeof submitted.productId==='string' && typeof submitted.purchaseDate==='number' &&
  Number.isFinite(submitted.purchaseDate) && submitted.purchaseDate<=now
  ? {at:submitted.purchaseDate,product:submitted.productId} : undefined;
 const appleChargeAt=charged && typeof tx.purchaseDate==='number' && Number.isFinite(tx.purchaseDate) &&
  tx.purchaseDate>0 && tx.purchaseDate<=now ? tx.purchaseDate : undefined;
 return {provider:'apple',mode,purchasedAt:tx.purchaseDate,submittedTransactionId:submitted.transactionId,currentTransactionId:tx.transactionId,applePurchaseAt,
 appleChargeAt,...(firstPurchase?{appleFirstPurchase:firstPurchase}:{}),
 ...(historicalTokenChange?{finishSubmittedTransaction:false as const}:{}),
 ...(sandboxEndedAt!==undefined && tokensMatch?{sandboxEndedAt}:{}),
 external:tx.originalTransactionId!,reference:tx.originalTransactionId!,accountToken:effectiveToken,product:tx.productId!,plan:product.plan,cycle:product.cycle,branches:product.branches,
 ...(renewal.autoRenewStatus!==0 && renewal.autoRenewStatus!==1 ? {appleRenewalUnknown:true as const} : {}),
 scheduledProductId:renewal.autoRenewStatus===1 && renewal.autoRenewProductId!==tx.productId ? renewal.autoRenewProductId : undefined,
 active:!tx.revocationDate && activeStatus,ended:expired||revokedAndEnded,until:new Date(until).toISOString(),cancel:renewal.autoRenewStatus!==1};
}
let googleAuth:GoogleAuth|undefined;
function google() { return googleAuth??=new GoogleAuth({credentials:JSON.parse(setting('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON')),scopes:['https://www.googleapis.com/auth/androidpublisher']}); }
export const tokenHash=(value:string)=>createHash('sha256').update(value).digest('hex');
async function googleRequest(path:string,method:'GET'|'POST'='GET',body:object={}) {
 const client=await google().getClient(); const response=await client.request<any>({url:`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.unomesa.android/${path}`,method,...(method==='POST'?{data:body}:{}),timeout:15000,retry:true});return response.data;
}
// Optional server-only lookup of previously verified purchases. Never resolve a
// purchase using a restaurant/account identifier supplied by the client.
// Called only after checking a verified purchase claim in its signed environment.
export async function claimedAppleToken(admin:any,rid:string,expected:string|null,signed:string|undefined) {
 if(!expected)return;
 if(signed && signed!==expected){
  const other=await admin.from('v2_store_identity').select('restaurant_id').eq('account_token',signed).maybeSingle();
  if(other.error)throw other.error;
  if(other.data && other.data.restaurant_id!==rid)return;
 }
 return expected;
}

export type AppleLegacyBindingLookup=(mode:'test'|'live',original:string,signedToken:string|undefined)=>Promise<string|undefined>;
export type StoreBindingLookup=(mode:'test'|'live',external:string)=>Promise<string|undefined>;
const validGoogleToken=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=4096&&!/[\s\x00-\x1f]/.test(value);
function googleAccountId(value:unknown):string|undefined {
 if(value===undefined||value===null)return undefined;
 if(typeof value!=='string'||!value.length||value.length>64||/[\s\x00-\x1f]/.test(value))throw new Error('GOOGLE_BINDING');
 return value;
}
type GoogleLineItem = {
 productId?: string;
 expiryTime?: string;
 offerDetails?: {basePlanId?: string};
 deferredItemReplacement?: {productId?: string};
};

function scheduledGoogleProduct(items: GoogleLineItem[], paid: GoogleLineItem): string | undefined {
 const target = paid.deferredItemReplacement?.productId;
 if (!target || target === paid.productId) return;
 // A deferred purchase carries two line items. Only show the future change
 // when the store names its product and the matching base plan is recognized.
 const future = items.find(line => line.productId === target && line.expiryTime == null);
 if (!future) return;
 try {
  storeProduct('google_play', target, future.offerDetails?.basePlanId);
  return target;
 } catch {
  // An unknown future offer must not invalidate the already-paid entitlement.
  return;
 }
}

export async function verifyGoogle(reference:string,lookupBinding?:StoreBindingLookup,knownMode?:StoreMode):Promise<StoreProof> {
 if(!reference||reference.length>4096||/[\s\x00-\x1f]/.test(reference))throw new Error('GOOGLE_TOKEN');
 let data;
 try {data=await googleRequest(`purchases/subscriptionsv2/tokens/${encodeURIComponent(reference)}`);}
 catch(error) {
  const response=(error as {response?:{status?:number;data?:{error?:{errors?:{reason?:string}[]}}}})?.response;
  if(response?.status===410 && response.data?.error?.errors?.some(issue=>issue.reason==='subscriptionNoLongerAvailable'))
   throw new BillingError('Google Play confirmó que esta suscripción venció hace más de 60 días.',409,'GOOGLE_CONFIRMED_ARCHIVE');
  throw error;
 }
 // The optional mode is supplied by the server when it rechecks the exact
 // purchase token of a persisted account. Interactive sales use deployment mode.
 const mode=data.testPurchase ? 'test':'live';
 const expectedMode=knownMode??storeMode('google_play');
 if(mode!==expectedMode) {
  if(mode==='test')throw new BillingError('Google Play identificó esta compra como una prueba. (UM-GP-TEST)',409,'STORE_PLAY_TEST_PURCHASE');
  throw new Error('GOOGLE_ENVIRONMENT');
 }
 // Pending payments never grant access and are never acknowledged.
 if(data.subscriptionState==='SUBSCRIPTION_STATE_PENDING') {
  const error=new BillingError('El pago todavía está pendiente en Google Play.',409,'STORE_PENDING');
  throw Object.assign(error,{googlePendingAccount:googleAccountId(data.externalAccountIdentifiers?.obfuscatedExternalAccountId),googleMode:mode});
 }
 if(data.subscriptionState==='SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED')throw new BillingError('La compra pendiente se canceló en Google Play.',409,'STORE_PURCHASE_CANCELLED');
 if(!['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_CANCELED','SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
      'SUBSCRIPTION_STATE_ON_HOLD','SUBSCRIPTION_STATE_PAUSED','SUBSCRIPTION_STATE_EXPIRED'].includes(data.subscriptionState))
  throw new Error('GOOGLE_SUBSCRIPTION_STATE');
 // Deferred replacements include the old paid item (with expiry) and a future
 // item without expiry. Grant only the paid item until the effective renewal.
 const items=(data.lineItems||[]).filter((i:any)=>Number.isFinite(Date.parse(i.expiryTime))).sort((a:any,b:any)=>Date.parse(b.expiryTime)-Date.parse(a.expiryTime));
 if(!items.length||items.filter((i:any)=>Date.parse(i.expiryTime)>Date.now()).length>1)throw new Error('GOOGLE_LINE_ITEMS');const item=items[0];
 const product=storeProduct('google_play',item.productId,item.offerDetails?.basePlanId);
 const until=Date.parse(item.expiryTime);if(!Number.isFinite(until))throw new Error('GOOGLE_EXPIRY');
 const ended=data.subscriptionState==='SUBSCRIPTION_STATE_EXPIRED';
 if(ended && until>Date.now())throw new Error('GOOGLE_EXPIRY');
 const started=Date.parse(data.startTime);
 const external=tokenHash(reference),context=data.outOfAppPurchaseContext;
 let resubscription:StoreProof['resubscription'];
 if(context){
  // Play removes this context after acknowledgement. The expired token is
  // useful for our database lookup, even after Google's 60-day API limit.
  const expired=context.expiredPurchaseToken;
  if(data.acknowledgementState!=='ACKNOWLEDGEMENT_STATE_PENDING'||!Number.isFinite(Date.parse(data.startTime))||
   (expired!==undefined&&(!validGoogleToken(expired)||expired===reference))||data.linkedPurchaseToken)throw new Error('GOOGLE_RESUBSCRIPTION');
  resubscription={expired:expired?tokenHash(expired):undefined,startedAt:new Date(data.startTime).toISOString()};
 }
 const currentId=googleAccountId(data.externalAccountIdentifiers?.obfuscatedExternalAccountId);
 const expiredId=googleAccountId(context?.expiredExternalAccountIdentifiers?.obfuscatedExternalAccountId);
 if(currentId&&expiredId&&currentId!==expiredId)throw new Error('GOOGLE_BINDING');
 // After acknowledgement, the saved new purchase is a durable fallback if
 // externalAccountIdentifiers is temporarily absent in a subsequent API read.
 const accountToken=currentId||expiredId||await lookupBinding?.(mode,resubscription?.expired||external);
 if(!accountToken)throw new Error('GOOGLE_BINDING');
 const profileId=googleAccountId(data.externalAccountIdentifiers?.obfuscatedExternalProfileId)||googleAccountId(context?.expiredExternalAccountIdentifiers?.obfuscatedExternalProfileId);
 const cancelled=data.subscriptionState==='SUBSCRIPTION_STATE_CANCELED';
 const renewingState=['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_IN_GRACE_PERIOD'].includes(data.subscriptionState);
 const active=renewingState||cancelled;
 const scheduledProductId=renewingState && until>Date.now() ? scheduledGoogleProduct(data.lineItems,item) : undefined;
 return {provider:'google_play',mode,external,reference,purchasedAt:Number.isFinite(started)?started:undefined,accountToken,product:item.productId,plan:product.plan,cycle:product.cycle,branches:product.branches,active,ended,until:new Date(until).toISOString(),cancel:cancelled || (!item.autoRenewingPlan?.autoRenewEnabled&&!item.deferredItemReplacement),scheduledProductId,resubscription,
 linked:data.linkedPurchaseToken?tokenHash(data.linkedPurchaseToken):undefined,
 acknowledge:data.acknowledgementState==='ACKNOWLEDGEMENT_STATE_PENDING'&&active&&until>Date.now()?async()=>{await googleRequest(`purchases/subscriptions/${encodeURIComponent(item.productId)}/tokens/${encodeURIComponent(reference)}:acknowledge`,'POST',resubscription?{externalAccountIds:{obfuscatedAccountId:accountToken,...(profileId?{obfuscatedProfileId:profileId}:{})}}:{});}:undefined};
}
export async function verifyGooglePush(authorization:string|null) {
 const token=authorization?.match(/^Bearer (.+)$/)?.[1];if(!token)throw new BillingError('Unauthorized',401);
 const ticket=await new OAuth2Client().verifyIdToken({idToken:token,audience:setting('GOOGLE_PLAY_PUSH_AUDIENCE').trim()});const data=ticket.getPayload();
 if(!data?.email_verified||data.email!==setting('GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT').trim()||!['accounts.google.com','https://accounts.google.com'].includes(data.iss))throw new BillingError('Unauthorized',401);
}
export const verifyStore=(provider:StoreProvider,reference:string,lookupBinding?:StoreBindingLookup,knownMode?:StoreMode,appleCurrentBinding?:StoreBindingLookup,appleLegacyBinding?:AppleLegacyBindingLookup,deviceProof?:unknown)=>provider==='apple'?verifyApple(reference,knownMode,appleCurrentBinding,appleLegacyBinding,deviceProof):verifyGoogle(reference,lookupBinding,knownMode);
