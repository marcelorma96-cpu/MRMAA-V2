import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { AppStoreServerAPIClient, Environment, SignedDataVerifier, Status, VerificationException, VerificationStatus } from '@apple/app-store-server-library';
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
export function appleSandboxRestaurantIds(): string[] {
 const values = (process.env.APPLE_SANDBOX_RESTAURANT_IDS || '').split(',').map(id => id.trim().toLowerCase());
 return [...new Set(values.filter(id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))];
}
export function storeMode(provider:StoreProvider, restaurantId?:string, boundMode?:string):StoreMode {
 const name=provider==='apple'?'APPLE_BILLING_MODE':'GOOGLE_PLAY_BILLING_MODE',value=setting(name).trim();
 if(value!=='test'&&value!=='live')configurationError(name,'invalid');
 // An established live purchase must stay live even if an administrator lists its ID by mistake.
 if(provider==='apple' && value==='live' && restaurantId && boundMode!=='live' && appleSandboxRestaurantIds().includes(restaurantId.toLowerCase()))return 'test';
 return value;
}
export function storeEnabled(provider:StoreProvider) {return process.env[provider==='apple'?'APPLE_BILLING_ENABLED':'GOOGLE_PLAY_BILLING_ENABLED']?.trim()==='true';}
export function assertStoreCredentials(provider:StoreProvider,mode:'test'|'live') {
 const names=provider==='apple'?['APPLE_PRIVATE_KEY','APPLE_KEY_ID','APPLE_ISSUER_ID',...(mode==='live'?['APPLE_APP_ID']:[])]:['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON'];
 for(const name of names)setting(name);
 if(provider==='apple'&&mode==='live'&&!/^[1-9]\d*$/.test(setting('APPLE_APP_ID').trim()))configurationError('APPLE_APP_ID','invalid');
}
export function assertStoreEnabled(provider:StoreProvider) {if(!storeEnabled(provider))throw new BillingError('Las compras en esta tienda todavía no están disponibles.',503,'STORE_DISABLED');}
export function assertTestRestaurant(mode:string,rid:string,provider?:StoreProvider,isolatedAppleSandbox=false) {
 if(mode!=='test')return;
 const id=rid.toLowerCase();
 if(provider==='apple' && (isolatedAppleSandbox || appleSandboxRestaurantIds().includes(id)))return;
 if(!setting('STORE_TEST_RESTAURANT_IDS').split(',').some(value=>value.trim().toLowerCase()===id)){
  throw new BillingError('Las compras de prueba requieren un restaurante de pruebas autorizado.',403,'STORE_TEST_RESTAURANT');
 }
}
export function appleVerifier(mode=storeMode('apple')) {
 const roots=['AppleRootCA-G3.cer','AppleRootCA-G2.cer'].map(f=>readFileSync(join(process.cwd(),'certificates',f)));
 return new SignedDataVerifier(roots,true,mode==='test'?Environment.SANDBOX:Environment.PRODUCTION,'com.unomesa.app',mode==='live'?Number(setting('APPLE_APP_ID')):undefined);
}
// Both environments may deliver to the same URL. Only retry a fully signed
// notification whose app/environment identifiers failed the live verifier.
export async function verifiedAppleNotification(signedPayload:string) {
 const mode=storeMode('apple'), verifier=appleVerifier(mode);
 try {return {mode,verifier,notice:await verifier.verifyAndDecodeNotification(signedPayload)};}
 catch(error) {
  if(mode!=='live'||!appleSandboxRestaurantIds().length || !(error instanceof VerificationException) ||
   ![VerificationStatus.INVALID_APP_IDENTIFIER,VerificationStatus.INVALID_ENVIRONMENT].includes(error.status))throw error;
  const sandbox=appleVerifier('test');
  return {mode:'test' as const,verifier:sandbox,notice:await sandbox.verifyAndDecodeNotification(signedPayload)};
 }
}
export async function verifyApple(reference:string,mode=storeMode('apple')):Promise<StoreProof> {
 if(!/^\d{1,40}$/.test(reference)) throw new Error('APPLE_REFERENCE');
 const verifier=appleVerifier(mode);
 const api=new AppStoreServerAPIClient(setting('APPLE_PRIVATE_KEY').replace(/\\n/g,'\n'),setting('APPLE_KEY_ID'),setting('APPLE_ISSUER_ID'),'com.unomesa.app',mode==='test'?Environment.SANDBOX:Environment.PRODUCTION);
 const initial=await api.getTransactionInfo(reference);
 const original=await verifier.verifyAndDecodeTransaction(initial.signedTransactionInfo!);
 if(!original.originalTransactionId)throw new Error('APPLE_ORIGINAL');
 const states=await api.getAllSubscriptionStatuses(original.originalTransactionId);
 const item=states.data?.flatMap(g=>g.lastTransactions||[]).find(t=>t.originalTransactionId===original.originalTransactionId);
 if(!item?.signedTransactionInfo||!item.signedRenewalInfo)throw new Error('APPLE_STATE');
 const tx=await verifier.verifyAndDecodeTransaction(item.signedTransactionInfo), renewal=await verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo);
 if(tx.originalTransactionId!==original.originalTransactionId||renewal.originalTransactionId!==tx.originalTransactionId||!tx.appAccountToken||tx.inAppOwnershipType!=='PURCHASED'||tx.type!=='Auto-Renewable Subscription')throw new Error('APPLE_BINDING');
 const product=storeProduct('apple',tx.productId!);
 const until=item.status===Status.BILLING_GRACE_PERIOD ? renewal.gracePeriodExpiresDate : tx.expiresDate;
 if(!until||!Number.isFinite(until))throw new Error('APPLE_EXPIRY');
 return {provider:'apple',mode,external:tx.originalTransactionId!,reference:tx.originalTransactionId!,accountToken:tx.appAccountToken.toLowerCase(),product:tx.productId!,plan:product.plan,cycle:product.cycle,branches:product.branches,
 scheduledProductId:renewal.autoRenewStatus===1 && renewal.autoRenewProductId!==tx.productId ? renewal.autoRenewProductId : undefined,
 active:!tx.revocationDate && [Status.ACTIVE,Status.BILLING_GRACE_PERIOD].includes(item.status!),ended:item.status===Status.EXPIRED||(item.status===Status.REVOKED&&renewal.autoRenewStatus!==1),until:new Date(until).toISOString(),cancel:renewal.autoRenewStatus!==1};
}
let googleAuth:GoogleAuth|undefined;
function google() { return googleAuth??=new GoogleAuth({credentials:JSON.parse(setting('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON')),scopes:['https://www.googleapis.com/auth/androidpublisher']}); }
export const tokenHash=(value:string)=>createHash('sha256').update(value).digest('hex');
async function googleRequest(path:string,method:'GET'|'POST'='GET',body:object={}) {
 const client=await google().getClient(); const response=await client.request<any>({url:`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.unomesa.android/${path}`,method,...(method==='POST'?{data:body}:{}),timeout:15000,retry:true});return response.data;
}
// Optional server-only lookup of previously verified purchases. Never resolve a
// purchase using a restaurant/account identifier supplied by the client.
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

export async function verifyGoogle(reference:string,lookupBinding?:StoreBindingLookup):Promise<StoreProof> {
 if(!reference||reference.length>4096||/[\s\x00-\x1f]/.test(reference))throw new Error('GOOGLE_TOKEN');
 const data=await googleRequest(`purchases/subscriptionsv2/tokens/${encodeURIComponent(reference)}`);
 const mode=data.testPurchase ? 'test':'live'; if(mode!==storeMode('google_play'))throw new Error('GOOGLE_ENVIRONMENT');
 // Pending payments never grant access and are never acknowledged.
 if(data.subscriptionState==='SUBSCRIPTION_STATE_PENDING')throw new BillingError('El pago todavía está pendiente en Google Play.',409,'STORE_PENDING');
 if(data.subscriptionState==='SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED')throw new BillingError('La compra pendiente se canceló en Google Play.',409,'STORE_PURCHASE_CANCELLED');
 // Deferred replacements include the old paid item (with expiry) and a future
 // item without expiry. Grant only the paid item until the effective renewal.
 const items=(data.lineItems||[]).filter((i:any)=>Number.isFinite(Date.parse(i.expiryTime))).sort((a:any,b:any)=>Date.parse(b.expiryTime)-Date.parse(a.expiryTime));
 if(!items.length||items.filter((i:any)=>Date.parse(i.expiryTime)>Date.now()).length>1)throw new Error('GOOGLE_LINE_ITEMS');const item=items[0];
 const product=storeProduct('google_play',item.productId,item.offerDetails?.basePlanId);
 const until=Date.parse(item.expiryTime);if(!Number.isFinite(until))throw new Error('GOOGLE_EXPIRY');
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
 return {provider:'google_play',mode,external,reference,accountToken,product:item.productId,plan:product.plan,cycle:product.cycle,branches:product.branches,active,ended:data.subscriptionState==='SUBSCRIPTION_STATE_EXPIRED',until:new Date(until).toISOString(),cancel:cancelled || (!item.autoRenewingPlan?.autoRenewEnabled&&!item.deferredItemReplacement),scheduledProductId,resubscription,
 linked:data.linkedPurchaseToken?tokenHash(data.linkedPurchaseToken):undefined,
 acknowledge:data.acknowledgementState==='ACKNOWLEDGEMENT_STATE_PENDING'&&active&&until>Date.now()?async()=>{await googleRequest(`purchases/subscriptions/${encodeURIComponent(item.productId)}/tokens/${encodeURIComponent(reference)}:acknowledge`,'POST',resubscription?{externalAccountIds:{obfuscatedAccountId:accountToken,...(profileId?{obfuscatedProfileId:profileId}:{})}}:{});}:undefined};
}
export async function verifyGooglePush(authorization:string|null) {
 const token=authorization?.match(/^Bearer (.+)$/)?.[1];if(!token)throw new BillingError('Unauthorized',401);
 const ticket=await new OAuth2Client().verifyIdToken({idToken:token,audience:setting('GOOGLE_PLAY_PUSH_AUDIENCE')});const data=ticket.getPayload();
 if(!data?.email_verified||data.email!==setting('GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT')||!['accounts.google.com','https://accounts.google.com'].includes(data.iss))throw new BillingError('Unauthorized',401);
}
export const verifyStore=(provider:StoreProvider,reference:string,lookupBinding?:StoreBindingLookup,appleMode?:StoreMode)=>provider==='apple'?verifyApple(reference,appleMode):verifyGoogle(reference,lookupBinding);
