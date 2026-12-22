'use client';
import {useState,useEffect,useCallback,useRef} from 'react';
import {supabase} from '@/lib/supabase';
import {abortableRead} from '@/lib/initial-read';
import {sessionTokenId} from '@/lib/session-verification';
import {useAppPreferences} from './app-preferences';
import {planFor} from '@/lib/plans';
import {appleReceiptRetryDelay,deviceSandboxEvidence,supportsAppleDeviceProof,nativeStore,nativeShell,storeRequest} from '@/lib/store-native';
import {STORE_CATALOG} from '@/lib/store-catalog';
import {invalidateAppleStoreState,rememberAppleStoreState,readAppleStoreState,supportsAppleStoreState,supportsApplePurchasePreflight,verifiedAppleState,withCurrentAppleDeviceProof,type VerifiedAppleState} from '@/lib/apple-store-session';
import {useTrialDays} from './use-trial-days';
import {accountTrialEnd,trialDaysText,billingPresentation,managementProvider,sourceEnded,providerName,providerNeedsConfirmation,subscriptionLabel,type BillingSource} from '@/lib/billing-presentation';
import {APPLE_SUBSCRIPTIONS_URL,ORIGINAL_PROVIDER_NOTICE,subscriptionManagement} from '@/lib/subscription-management';
import {legalHref} from '@/lib/legal-routes';
import {StoreBillingError, storeErrorCode, storeErrorMessage, appleStatusMessage, appleClaimReference, appleTokenMismatch, appleChainReference, appleChainMessage, type AppleChainReference} from '@/lib/store-billing-message';
import styles from './store-billing.module.css';
type BillingNotice = keyof typeof billingNotices;
const billingNotices = {
  scheduled: ['El cambio de plan está programado para la renovación. Tu plan actual sigue activo hasta entonces.', 'Your plan change is scheduled for renewal. Your current plan remains active until then.'],
  active: ['Compra verificada. Arriba puedes ver tu plan vigente.', 'Purchase verified. Your current plan is shown above.'],
  inactive: ['Compra restaurada. La suscripción está inactiva.', 'Purchase restored. The subscription is inactive.'],
  firstAppleInterrupted: ['Apple todavía no confirma el pago. Puedes comprobar el estado aquí.', 'Apple has not confirmed the payment. You can check its status here.'],
  firstApplePending: ['Apple todavía debe confirmar el pago. Te daremos acceso al plan cuando Apple lo apruebe.', 'Apple still needs to confirm the payment. We’ll activate the plan once Apple approves it.'],
  pending: ['Pendiente de aprobación o pago en la tienda. No vuelvas a pagar.', 'Awaiting approval or payment in the store. Do not pay again.'],
  cancelled: ['Compra cancelada.', 'Purchase cancelled.'],
  abandoned: ['Intento descartado. Ya puedes elegir un plan.', 'Checkout discarded. You can now choose a plan.'],
  unconfirmed: ['La tienda aún no ha confirmado el pago. Comprueba el estado antes de volver a pagar.', 'The store has not confirmed a purchase. Check its status before paying again.'],
  refreshed: ['Estado verificado con tu proveedor de pago.', 'Status verified with your payment provider.'],
  expired: ['El período de la compra anterior terminó. Consulta el estado de tu suscripción.', 'The previous purchase period ended. Check your subscription status.'],
  superseded: ['Apple informa que hay una suscripción más reciente. Comprueba tu plan en Apple.', 'Apple reports a newer subscription. Check your plan in Apple.'],
  settledTest: ['Apple confirmó el fin de la compra de prueba anterior. La sincronización está completa. Puedes elegir un plan.', 'Your earlier test purchase ended and has finished syncing with Apple. You can now choose a plan.'],
  previousTestReceipt: ['Apple devolvió un comprobante de prueba vencido. Aún no se ha confirmado una compra nueva para este restaurante.', 'Apple returned an expired test receipt. A new purchase for this restaurant has yet to be confirmed.'],
  recovered: ['Apple confirmó tu suscripción vigente para este restaurante. Revisa el plan que aparece arriba.', 'Apple confirmed your current subscription for this restaurant. Check the plan shown above.'],
  available: ['Apple no encontró compras para este restaurante con la cuenta de la tienda actual.', 'Apple found no purchases for this restaurant with the current store account.'],
  unlinked: ['Todavía no hay una suscripción de pago vinculada.', 'No paid subscription is linked yet.'],
} as const;

const sessionHelp = {
 'UM-AP-SESSION-DEVICE': ['Toca Reintentar acceso en el dispositivo donde confirmaste la compra.', 'Choose Retry access on the device where you confirmed the purchase.'],
 'UM-AP-SESSION-RECEIPT': ['Restaura la compra con la misma cuenta de Apple y el mismo restaurante.', 'Restore the purchase with the same Apple Account and restaurant.'],
 'UM-AP-SESSION-LOGIN': ['Vuelve a ingresar a UnoMesa con la cuenta del restaurante y restaura la compra.', 'Sign back in to UnoMesa with the restaurant account and restore the purchase.'],
 'UM-AP-SESSION-ELIGIBILITY': ['Contacta a soporte de UnoMesa con este código para revisar el acceso del restaurante.', 'Contact UnoMesa support with this code to review the restaurant’s access.'],
 'UM-AP-SESSION-GRANT': ['Toca Reintentar acceso. Si continúa, comparte este código con soporte de UnoMesa.', 'Choose Retry access. If this continues, share this code with UnoMesa support.'],
} as const;

type VerifiedPlanState = {
 verified?: boolean; status?: string; productId?: string; scheduledProductId?: string; reason?: string;
};
function scheduledPlan(state: VerifiedPlanState) {
 return state.verified && state.status==='active' && !!state.scheduledProductId && state.scheduledProductId!==state.productId;
}
function refreshNotice(state: VerifiedPlanState): BillingNotice {
 if (scheduledPlan(state)) return 'scheduled';
 if (state.verified) return 'refreshed';
 if (state.reason==='payment_pending') return 'pending';
 if (state.reason==='pending_purchase_cancelled') return 'cancelled';
 if (state.reason==='checkout_unverified') return 'unconfirmed';
 return state.reason==='archived_expired' ? 'expired' : 'unlinked';
}

function appleOwnershipConflict(error: unknown) {
 return appleChainReference(error) || appleClaimReference(error);
}

function appleCheckoutMismatch(error: unknown) {
 if(appleClaimReference(error)==='UM-AP-CLAIM-TEST')return 'test';
 if(appleTokenMismatch(error))return 'either';
}

type CheckoutConfirmation = {
 checkoutOwnerId: string; checkoutStartedAt: number; productId: string; plan: string; cycle: string; branches: number;
};
type CheckoutProof = VerifiedPlanState & {
 provider?: string; mode?: string; plan?: string; cycle?: string; branches?: number; can_checkout?: boolean;
 ends_at?: string; purchasedAt?: number; finishSubmittedTransaction?: boolean;
};
function purchasedMode(proof:CheckoutProof, checkout:CheckoutConfirmation, provider:ReturnType<typeof nativeStore>) {
 if(proof.verified!==true || proof.provider!==provider || proof.productId!==checkout.productId ||
    proof.plan!==checkout.plan || proof.cycle!==checkout.cycle || proof.branches!==checkout.branches ||
    proof.status!=='active' || proof.can_checkout!==false || !(Date.parse(proof.ends_at||'')>Date.now()) ||
    proof.finishSubmittedTransaction===false || (proof.mode!=='test' && proof.mode!=='live') ||
    !Number.isFinite(checkout.checkoutStartedAt) || typeof proof.purchasedAt!=='number' ||
    !Number.isFinite(proof.purchasedAt) || proof.purchasedAt<checkout.checkoutStartedAt)return;
 return proof.mode;
}
type ExplicitAppleCheck = {
 currentReference?:string;
 references: ReadonlySet<string>;
 synced?: boolean;
 openRestaurant?: true;
 selectedProduct?: string;
};
type AppleReceipt = {reference: string; product?: string; attempt?: string; conflict?: AppleChainReference; endedTest?: true; checkout?: CheckoutConfirmation};
let evidenceRevision = 0;

function savedReceipt(key: string | null): AppleReceipt | null {
 if (!key) return null;
 try {
  const value = JSON.parse(sessionStorage.getItem(key) || 'null');
  return value && (!value.conflict || ['UM-AP-CHAIN','UM-AP-CHAIN-TEST','UM-AP-CHAIN-OTHER','UM-AP-CHAIN-OTHER-TEST'].includes(value.conflict)) && typeof value.reference === 'string' && /^\d{1,40}$/.test(value.reference) ? value : null;
 } catch { return null; }
}

// Only used by the restricted iOS entry screen. The billing source and all
// purchase permissions still come from the original account and store checks.
export type BillingPanelProps={restaurantId:string;appleEntry?:'plans'|'unverified'|'pending'};
// Supabase auth can be waiting for a storage lock after iOS returns from an Apple sheet.
async function billingRead<T>(read: PromiseLike<T>) {
 const timeout = new AbortController();
 const timer = setTimeout(() => timeout.abort(new StoreBillingError('STORE_BILLING_READ_TIMEOUT')), 15000);
 try { return await abortableRead(read, timeout.signal); }
 finally { clearTimeout(timer); }
}
type BillingRouterProps=BillingPanelProps & {Lemon:React.ComponentType<{restaurantId:string;billingSource?:BillingSource}>};
export function BillingRouter(props:BillingRouterProps) {
 return <BillingAccount key={props.restaurantId} {...props}/>;
}
function BillingAccount({restaurantId,Lemon,appleEntry}:BillingRouterProps) {
 const {language}=useAppPreferences(),en=language==='en';
 const [result,setResult]=useState<{id:string;data:any}|null>(null);
 const request=useRef(0);
 const activeAction=useRef<symbol|null>(null);
 const beginAction=useCallback(()=>{
  const id=Symbol();
  activeAction.current=id;
  // A focus/visibility read started before the customer tapped can finish after StoreKit opens.
  request.current++;
  return ()=>{if(activeAction.current===id)activeAction.current=null;};
 },[]);
 const load=useCallback(async()=>{
  const version=++request.current;
  const publish=(data:any)=>{if(version===request.current)setResult({id:restaurantId,data});};
  try {
   const selected=await billingRead(supabase.rpc('v2_account_billing',{p_restaurant:restaurantId}));
   if(selected.error||!selected.data)throw new Error();
   const root=selected.data.billing_root_id||restaurantId;
   if(!selected.data.is_owner){
    // Ask only about a location to which this member has already been admitted.
    const source=await billingRead(supabase.rpc('v2_billing_source',{p_restaurant:restaurantId}));
    const visible=source.error?null:source.data;
    publish({account:selected.data,provider:visible?.provider,mode:visible?.mode,rootId:root,canCheckout:false});
    return;
   }
   const [account,source]=await billingRead(Promise.all([root===restaurantId?selected:supabase.rpc('v2_account_billing',{p_restaurant:root}),supabase.rpc('v2_billing_source',{p_restaurant:root})]));
   if(account.error||source.error||!account.data)throw new Error();
   const billing={account:account.data,rootId:root,provider:source.data?.provider,mode:source.data?.mode,canCheckout:source.data?.can_checkout,billingSource:source.data||{}};
   const manager=managementProvider(billing.billingSource);
   const pendingApple=billing.provider==='apple' && billing.billingSource.checkout_pending===true;
   if(nativeStore()!=='apple'||account.data.trial_exempt||(manager&&manager!=='apple'&&!pendingApple)){publish(billing);return;}
   const session=(await billingRead(supabase.auth.getSession())).data.session;
   if(!session)throw new StoreBillingError('STORE_SIGN_IN');
   const scoped={...billing,ownerId:session.user.id};
   if(!supportsAppleStoreState()){publish(scoped);return;}
   const appleRevision=++evidenceRevision;
   if(version===request.current)setResult(previous=>{
    const old=previous?.id===restaurantId&&previous.data?.ownerId===scoped.ownerId&&previous.data?.rootId===root?previous.data:null;
    // On first entry, the commercial account may describe a previous provider.
    // Wait for this device before presenting a current plan or any purchase controls.
    if(!old)return null;
    return {id:restaurantId,data:{...scoped,checkingApple:true,appleState:old?.appleState,appleRevision:old?.appleRevision,appleReadError:old?.appleReadError}};
   });
   try {
    const appleState=await readAppleStoreState({restaurantId:root,accessToken:session.access_token});
    publish({...scoped,appleState,appleRevision});
   } catch (cause) {
    if(storeErrorCode(cause)==='STORE_ACCOUNT_MISMATCH'){
     // The current store evidence no longer authenticates this device preview.
     publish({...scoped,appleReadError:{cause},appleState:null,appleRevision});
     return;
    }
    if(version===request.current)setResult(previous=>{
     const old=previous?.id===restaurantId&&previous.data?.ownerId===scoped.ownerId&&previous.data?.rootId===root?previous.data:null;
     // An unavailable status check cannot resolve the last confirmed ownership conflict.
     const priorError=old?.appleReadError;
     const appleReadError=appleOwnershipConflict(priorError?.cause)?priorError:{cause};
     return {id:restaurantId,data:{...scoped,appleReadError,appleState:old?.appleState,appleRevision:old?.appleRevision}};
    });
   }
  } catch {publish(null);}
 },[restaurantId]);
 useEffect(()=>{
  void load();
  // Closing the native sheet may send focus and a store update before its purchase result.
  // The explicit operation already reconciles and reloads. Keep its receipt handler mounted.
  const refresh=()=>{if(!activeAction.current)void load();};
  const refreshVisible=()=>{if(document.visibilityState==='visible')refresh();};
  window.addEventListener('focus',refreshVisible);
  document.addEventListener('visibilitychange',refreshVisible);
  if(supportsAppleStoreState())window.addEventListener('unomesa:apple-state-changed',refresh);
  // A web checkout can change the origin while this page stays open.
  if(!nativeShell())window.addEventListener('mrmaa:billing-updated',refresh);
  return()=>{
   request.current++;
   window.removeEventListener('focus',refreshVisible);
   document.removeEventListener('visibilitychange',refreshVisible);
   window.removeEventListener('unomesa:apple-state-changed',refresh);
   window.removeEventListener('mrmaa:billing-updated',refresh);
  };
 },[load]);
 const firstRetryAt = result?.data?.billingSource?.first_apple_state==='armed'
  ? result.data.billingSource.first_apple_retry_at : null;
 useEffect(()=>{
  const expiry=Date.parse(firstRetryAt || '');
  if(!Number.isFinite(expiry))return;
  const refresh=()=>{
   if(activeAction.current){timer=setTimeout(refresh,1000);return;}
   void load();
  };
  let timer=setTimeout(refresh,Math.max(0,expiry-Date.now())+200);
  return()=>clearTimeout(timer);
 },[firstRetryAt,load]);
 if(!result||result.id!==restaurantId)return <p role="status">{en?'Loading subscription…':'Cargando suscripción…'}</p>;
 const data=result.data;
 if(!data && appleEntry && nativeStore()==='apple')return <section role="alert">
  <p>{en?'Your subscription details are temporarily unavailable.':'Por el momento no se pudo consultar tu suscripción.'}</p>
  <button type="button" className="secondary" onClick={()=>void load()}>{en?'Refresh status':'Actualizar estado'}</button>
 </section>;
 if(!data)return <section role="alert"><p>{en?'Could not load your subscription. Check your connection and try again.':'No se pudo cargar la suscripción. Revisa tu conexión y vuelve a intentarlo.'}</p><button onClick={()=>void load()}>{en?'Retry':'Reintentar'}</button></section>;
 const root=data.rootId||restaurantId;
 const webOwner=data.account.is_owner&&!nativeShell();
 const firstAppleCheckout=!data.provider&&['armed','pending'].includes(data.billingSource?.first_apple_state);
 const manager=managementProvider(data.billingSource||{},data.provider);
 const pendingWeb=(data.provider==='lemon_squeezy'||data.provider==='stripe') && data.billingSource?.checkout_pending===true;
 const webBilling=webOwner&&!firstAppleCheckout&&
  ((manager==='lemon_squeezy'||manager==='stripe')||(!manager&&(!data.billingSource?.checkout_pending||pendingWeb)));
 const sourceName=providerName(manager,en);
 return <>
  {data.account.is_owner&&data.billingSource?.late_apple_charge===true&&sourceName&&data.provider!=='apple'&&<p role="alert" className={styles.error}>
   {en?`Apple reports a separate subscription from an earlier checkout. Your UnoMesa plan is managed by ${sourceName}. Check your Apple subscriptions and turn off renewal there if you did not intend to subscribe.`:`Apple informa de otra suscripción de un intento anterior. Tu plan de UnoMesa se gestiona en ${sourceName}. Revisa tus suscripciones de Apple y desactiva allí la renovación si no tenías intención de suscribirte.`} <a href={APPLE_SUBSCRIPTIONS_URL} target="_blank" rel="noopener noreferrer">{en?'View Apple subscriptions':'Ver suscripciones de Apple'}</a>
  </p>}
  {webBilling?<Lemon restaurantId={root} billingSource={data.billingSource}/>:
   <StoreBillingPanel key={JSON.stringify([root,data.ownerId])} restaurantId={root} {...data} appleEntry={appleEntry} reload={load} beginAction={beginAction}/>
  }
 </>;
}
function StoreBillingPanel({restaurantId,appleEntry,account:canonicalAccount,provider:canonicalProvider,mode:canonicalMode,canCheckout:canonicalCheckout,billingSource={},reload,beginAction,ownerId,appleState,appleRevision=0,checkingApple=false,appleReadError}:BillingPanelProps & {account:any;provider:string|null;mode:string|null;canCheckout:boolean;billingSource?:BillingSource;reload:()=>Promise<void>;beginAction:()=>()=>void;ownerId?:string;appleRevision?:number;appleState?:VerifiedAppleState|null;checkingApple?:boolean;appleReadError?:{cause:unknown}}) {
 const {language}=useAppPreferences(),en=language==='en',native=nativeStore(),shell=nativeShell();
 const returnPending=useRef(false);
 const summary=useRef<HTMLDivElement>(null);
 const plans=useRef<HTMLDivElement>(null);
 const purchaseError=useRef<HTMLParagraphElement>(null);
 const [workingProduct,setWorkingProduct]=useState('');
 const mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const receiptKey=native==='apple'&&canonicalAccount.is_owner&&ownerId ? `unomesa:apple-verification:${ownerId}:${restaurantId}` : null;
 const [receipt,setReceipt]=useState<AppleReceipt|null>(()=>savedReceipt(receiptKey));
 const restoredReceipt=useRef(receipt);
 const observedFirstCheckout=useRef(false);
 const awaitingAppleUpdate=useRef<{checkout:CheckoutConfirmation;reference:string}|null>(null);
 function keepReceipt(value:AppleReceipt|null) {
  setReceipt(value);
  if(!receiptKey)return;
  try {
   if(value)sessionStorage.setItem(receiptKey,JSON.stringify(value));
   else sessionStorage.removeItem(receiptKey);
  } catch { /* StoreKit also retains unfinished transactions. */ }
 }
 const apiToken=useRef('');
 const [operationApple,setOperationApple]=useState<{state:VerifiedAppleState|null;revision:number}|null>(null);
 const operationRevision=useRef(0);
 // Only the signed Apple result for the current device/account may supply its
 // sandbox billing display. The web and Google Play read production state.
 const latest=operationApple&&operationApple.revision>=appleRevision?operationApple.state:appleState;
 const candidate=native==='apple'&&canonicalAccount.is_owner&&!canonicalAccount.trial_exempt?latest:null;
 const manager=managementProvider(billingSource,canonicalProvider);
 const otherProvider=!!manager&&manager!=='apple';
 const hasLiveAppleSubscription=canonicalProvider==='apple'&&canonicalMode==='live'&&
  (billingSource.has_subscription??!!canonicalAccount.billing_current_period_end);
 const sandboxEvidence=candidate?.mode==='test'&&!otherProvider&&!hasLiveAppleSubscription?candidate:null;
 const expiredPreview=sandboxEvidence?.status==='active' && Date.parse(sandboxEvidence.ends_at)<=Date.now()?sandboxEvidence:null;
 // The signed current period can end while the page is open. A revoked store
 // subscription may still carry a nominal expiry in the future.
 const sandbox=sandboxEvidence&&!expiredPreview&&!(sandboxEvidence.status==='cancelled'&&sandboxEvidence.can_checkout)?sandboxEvidence:null;
 const activeSandbox=ownerId && sandbox?.status==='active' ? sandbox : null;
 const accessPending=activeSandbox?.sandboxAccessPending===true;
 const setupForAccess=accessPending && activeSandbox.sandboxAccessReason==='access_setup' && activeSandbox.sandboxAccessDiagnostic==='UM-AP-SESSION-SETUP';
 const updateForAccess=accessPending && activeSandbox.sandboxAccessReason==='device_update' && !supportsAppleDeviceProof();
 const sessionCode=activeSandbox?.sandboxAccessDiagnostic;
 const sessionAction=sessionCode && Object.hasOwn(sessionHelp,sessionCode) ? sessionHelp[sessionCode as keyof typeof sessionHelp][en?1:0] : null;
 const hasSandboxAccess=!!activeSandbox && !accessPending && Date.parse(activeSandbox.sandboxAccessUntil||'')>Date.now();
 const grantScope=hasSandboxAccess ? JSON.stringify([ownerId,restaurantId,activeSandbox.reference,activeSandbox.productId,activeSandbox.ends_at]) : '';
 const priorGrant=useRef('');
 useEffect(()=>{
  if(priorGrant.current===grantScope)return;
  priorGrant.current=grantScope;
  // A new period or a withdrawn grant requests a fresh server access decision.
  // Background reads of the same receipt must not create a refresh loop.
  window.dispatchEvent(new Event('mrmaa:billing-updated'));
 },[grantScope]);
 const deviceApple=candidate?.mode==='live'&&!otherProvider?candidate:sandbox;
 const account=deviceApple?{...canonicalAccount,plan_code:deviceApple.plan,billing_cycle:deviceApple.cycle,billing_current_period_end:deviceApple.ends_at,billing_cancel_at_period_end:deviceApple.cancel_at_period_end,subscription_status:deviceApple.status,branch_capacity:deviceApple.branches,can_write:deviceApple.status==='active'&&Date.parse(deviceApple.ends_at)>Date.now()}:canonicalAccount;
 const provider=manager||(deviceApple?'apple':null),mode=deviceApple?.mode??canonicalMode,canCheckout=deviceApple?.can_checkout??canonicalCheckout;
 const source=providerName(provider,en);
 const previousSource=providerName(billingSource.previous_provider,en);
 const pendingHandoff=billingSource.checkout_pending===true&&!deviceApple;
 const pendingStore=pendingHandoff?canonicalProvider:null;
 const pendingName=providerName(pendingStore,en);
 const resumeCheckout=pendingHandoff&&billingSource.resume_checkout===true&&billingSource.payment_pending!==true&&native===provider&&pendingStore===provider;
 const [unresolvedApple,setUnresolvedApple]=useState(false);
 const [firstAppleRecovery,setFirstAppleRecovery]=useState<{scope:string;state:'armed'|'pending'}|null>(null);
 const firstScope=JSON.stringify([restaurantId,ownerId]);
 const serverFirstState=account.is_owner&&!deviceApple&&!canonicalProvider?billingSource.first_apple_state:null;
 const localFirstState=serverFirstState==='pending'?'pending':firstAppleRecovery?.scope===firstScope?firstAppleRecovery.state:serverFirstState;
 const firstAppleHold=account.is_owner && !deviceApple && !canonicalProvider && (localFirstState==='armed'||localFirstState==='pending');
 const firstRetryAt=Date.parse(billingSource.first_apple_retry_at || '');
 const boundedFirstSheet=localFirstState==='armed' && Number.isFinite(firstRetryAt);
 const recoverAppleCheckout=account.is_owner&&!account.trial_exempt&&!receipt&&(
  (pendingStore==='apple'&&billingSource.resume_checkout===true&&billingSource.payment_pending!==true&&!!previousSource)||
  (native==='apple' && localFirstState==='armed' && !boundedFirstSheet && !deviceApple)
 );
 const inspectAppleCheckout=recoverAppleCheckout&&supportsAppleStoreState();
 const [discard,setDiscard]=useState<{challenge:string;references:string[];evidence:'store_restore'|'owner_checked_history'}|null>(null);
 const [historyChecked,setHistoryChecked]=useState(false);
 const [noPayment,setNoPayment]=useState(false);
 const endedSubscription=sourceEnded(billingSource)===true&&!deviceApple&&!pendingHandoff;
 const showCatalog=!!native&&(!provider||provider===native)&&(!pendingStore||pendingStore===native);
 const hasSubscription=deviceApple?true:billingSource.has_subscription;
 const maxLocations=native==='apple'?4:95;
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState<BillingNotice|null>(null),[error,setError]=useState<{cause:unknown}|null>(null),[products,setProducts]=useState<any[]>([]),[cycle,setCycle]=useState('month'),[branches,setBranches]=useState(Math.min(maxLocations,Math.max(1,account.branch_capacity||1)));
 function selectLocations(count:number) {
  if (!Number.isSafeInteger(count) || count<1 || count>maxLocations || count===branches) return;
  setProducts([]);
  setBranches(count);
  if (count>1) setCycle('month');
 }
 const [catalogLoading,setCatalogLoading]=useState(false),[catalogError,setCatalogError]=useState<{cause:unknown}|null>(null),[catalogAttempt,setCatalogAttempt]=useState(0);

 const canRecoverApple=native==='apple' && (pendingStore?pendingStore==='apple':!otherProvider);
 const readConflict=canRecoverApple && appleOwnershipConflict(appleReadError?.cause);
 const trialEnd=accountTrialEnd(account);
 const daysUntilBoundary=useTrialDays(trialEnd || (sandbox?.status==='active'?sandbox.ends_at:null));
 const trialDays=trialEnd ? daysUntilBoundary : 0;
 const view=billingPresentation(account);
 const needsConfirmation=!deviceApple&&providerNeedsConfirmation(account,billingSource);
 const applePicker=!!appleEntry && native==='apple' && showCatalog && account.is_owner && !account.trial_exempt;
 const grantPending=applePicker && (appleEntry==='pending' || accessPending);
 const canBuy=!grantPending&&account.is_owner&&!account.trial_exempt&&native&&!firstAppleHold&&(!pendingHandoff||resumeCheckout)&&!needsConfirmation&&showCatalog;
 const api=useCallback(async(action:string,extra:any={},productHint?:string,receiptLogin?:{key?:string})=>{
  const session=await billingRead(supabase.auth.getSession());const token=session.data.session?.access_token;if(!token||(ownerId&&session.data.session?.user.id!==ownerId))throw new StoreBillingError('STORE_SIGN_IN');
  if(receiptLogin){
   const login=sessionTokenId(token)||token;
   if(receiptLogin.key && receiptLogin.key!==login)throw new StoreBillingError('STORE_SIGN_IN');
   receiptLogin.key=login;
  }
  apiToken.current=token;
  const request=async(operation:string,args:any)=>{
   const response=await fetch(operation==='refresh'?'/api/billing/refresh':'/api/billing/store',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},signal:typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?AbortSignal.timeout(30000):undefined,body:JSON.stringify({restaurant_id:restaurantId,provider:native,action:operation,language,...args})});
   const result=await response.json();if(!response.ok)throw new StoreBillingError(result.code||'',result.error,response.status);return result;
  };
  if(native!=='apple'||(action!=='status'&&action!=='verify')||typeof extra.reference!=='string')return request(action,extra);
  // Build 44 can also look up the exact signed transaction in the selected product's group.
  // A hint never authorizes a plan. Verification and account binding stay on the server.
  let evidence=await deviceSandboxEvidence(extra.reference,productHint);
  if(productHint && !evidence.deviceProof)evidence=await deviceSandboxEvidence(extra.reference);
  const result=await request(action,{...extra,...evidence});
  const proof=await withCurrentAppleDeviceProof(result,extra.reference,(reference,deviceProof)=>request('status',{reference,deviceProof}));
  // The owner can switch logins while StoreKit or the server is responding.
  // Never use that earlier session's proof to paint a plan or finish a transaction.
  const latestSession=(await billingRead(supabase.auth.getSession())).data.session;
  if(!latestSession || latestSession.user.id!==session.data.session?.user.id ||
     (sessionTokenId(latestSession.access_token)||latestSession.access_token)!==(sessionTokenId(token)||token))
    throw new StoreBillingError('STORE_SIGN_IN');
  return proof;
 },[restaurantId,native,language,ownerId]);
 useEffect(()=>{
  let alive=true;
  setProducts([]);setCatalogError(null);setCatalogLoading(showCatalog);
  if(native&&showCatalog)void (async()=>{
   try{
    // IDs are public; StoreKit/Play supplies actual availability and prices.
    // Browsing never calls prepare/verify or changes the restaurant's billing.
    const catalog=STORE_CATALOG.filter(p=>p.branches===branches).map(p=>({...p,productId:p[native]}));
    const prices=await storeRequest('catalog',{products:catalog});
    if(alive)setProducts(prices.products||[]);
   }catch(e){if(alive)setCatalogError({cause:e});}
   finally{if(alive)setCatalogLoading(false);}
  })();
  return()=>{alive=false;};
 },[native,showCatalog,branches,en,catalogAttempt]);
 const showVerified=useCallback((state:VerifiedAppleState)=>{
  if(!mounted.current)return;
  operationRevision.current=++evidenceRevision;
  setOperationApple({state,revision:operationRevision.current});
  rememberAppleStoreState({restaurantId,accessToken:apiToken.current},state);
 },[restaurantId]);
 const clearDevicePreview=useCallback((verifiedEmpty=true)=>{
  if(!mounted.current)return;
  operationRevision.current=++evidenceRevision;
  setOperationApple({state:null,revision:operationRevision.current});
  if(verifiedEmpty)rememberAppleStoreState({restaurantId,accessToken:apiToken.current},null);
  else invalidateAppleStoreState();
  window.dispatchEvent(new Event('mrmaa:billing-updated'));
 },[restaurantId]);
 useEffect(()=>{
  if(!expiredPreview || !ownerId)return;
  let current=true;
  const check=async()=>{
   const session=(await billingRead(supabase.auth.getSession())).data.session;
   if(!current || session?.user.id!==ownerId || !session?.access_token)return;
   apiToken.current=session.access_token;
   invalidateAppleStoreState();
   const state=await readAppleStoreState({restaurantId,accessToken:session.access_token});
   if(!current)return;
   if(state)showVerified(state);
   else clearDevicePreview();
  };
  void check().catch(cause=>{
   if(!current)return;
   // The expired overlay is already hidden. Keep checkout gated until a fresh
   // signed result or an explicit scoped sync resolves the ownership question.
   if(storeErrorCode(cause)==='STORE_ACCOUNT_MISMATCH')window.dispatchEvent(new Event('mrmaa:billing-updated'));
   setError({cause});
  });
  return()=>{current=false;};
 },[expiredPreview?.reference,expiredPreview?.ends_at,ownerId,restaurantId,showVerified,clearDevicePreview]);
 const readCurrentOnRefresh=!!ownerId && !otherProvider && supportsAppleStoreState() && (!!deviceApple || canonicalProvider==='apple');
 const refresh=useCallback(async()=>{
  if(readCurrentOnRefresh){
   const session=(await billingRead(supabase.auth.getSession())).data.session;
   if(!session?.access_token || session.user.id!==ownerId)throw new StoreBillingError('STORE_SIGN_IN');
   apiToken.current=session.access_token;
   // Apple may have issued a different transaction while the management sheet was open.
   // A fresh on-device read includes that transaction's own proof and never opens checkout.
   invalidateAppleStoreState();
   const current=await readAppleStoreState({restaurantId,accessToken:session.access_token});
   if(current){showVerified(current);return current;}
   if(deviceApple)return {verified:false,reason:'no_subscription'};
  }
  if(deviceApple){
   let result;
   try{result=await api('status',{reference:deviceApple.reference});}
   catch(error){if(storeErrorCode(error)==='STORE_ACCOUNT_MISMATCH')clearDevicePreview(false);throw error;}
   const verified=verifiedAppleState(result,deviceApple.reference);
   if(verified)showVerified(verified);
   else if(result.verified===false && ['no_subscription','expired_before_binding','archived_expired','superseded','handoff_prior_epoch'].includes(result.reason))clearDevicePreview();
   else invalidateAppleStoreState();
   return result;
  }
  return api('refresh');
 },[api,deviceApple,showVerified,clearDevicePreview,ownerId,restaurantId,readCurrentOnRefresh]);
 useEffect(()=>{
  let alive=true;
  const returned=(event:Event)=>{
   if(document.visibilityState==='hidden'||!returnPending.current)return;
   if(event.type==='unomesa:billing-return')event.preventDefault();
   returnPending.current=false;
   void (async()=>{
    try {
     const state=await refresh();
     if(!alive)return;
     setNotice(refreshNotice(state));
     await reload();
     if(alive)window.dispatchEvent(new Event('mrmaa:billing-updated'));
    } catch(e){if(alive)setError({cause:e});}
   })();
  };
  window.addEventListener('focus',returned);
  document.addEventListener('visibilitychange',returned);
  window.addEventListener('unomesa:billing-return',returned);
  return()=>{
   alive=false;
   window.removeEventListener('focus',returned);
   document.removeEventListener('visibilitychange',returned);
   window.removeEventListener('unomesa:billing-return',returned);
  };
 },[refresh,reload]);
 // Other devices may stay open past a renewal or the end of a paid period.
 // Ask the recorded provider once at that boundary. Only the server authorizes checkout.
 const checkedPeriod=useRef('');
 const confirmedSource=canonicalProvider&&billingSource.has_subscription===true&&
  !sourceEnded(billingSource)&&!billingSource.checkout_pending&&canonicalAccount.is_owner&&!canonicalAccount.trial_exempt;
 const deadline=Math.max(Date.parse(canonicalAccount.billing_current_period_end||'')||0,Date.parse(canonicalAccount.grace_ends_at||'')||0);
 useEffect(()=>{
  if(!confirmedSource||!deadline)return;
  const period=[restaurantId,canonicalProvider,deadline].join('/');
  let alive=true,timer:ReturnType<typeof setTimeout>;
  const check=()=>{
   const remaining=deadline-Date.now();
   if(remaining>0){timer=setTimeout(check,Math.min(remaining+100,2147483000));return;}
   if(checkedPeriod.current===period||document.visibilityState==='hidden')return;
   checkedPeriod.current=period;
   void api('refresh').then(()=>{if(alive)return reload();}).catch(()=>{ /* The owner can retry from Refresh status. */ });
  };
  check();
  document.addEventListener('visibilitychange',check);
  return()=>{alive=false;clearTimeout(timer);document.removeEventListener('visibilitychange',check);};
 },[restaurantId,canonicalProvider,confirmedSource,deadline,api,reload]);
 const operation=useRef(false);
 const run=async(task:()=>Promise<unknown>,productKey='')=>{
  if(operation.current)return;
  operation.current=true;
  const endAction=beginAction();
  setWorkingProduct(productKey);
  const before=operationRevision.current;
  setBusy(true);setError(null);setNotice(null);setDiscard(null);setNoPayment(false);setHistoryChecked(false);
  try{
   await task();
   if(!mounted.current)return;
   await reload();
   if(mounted.current)window.dispatchEvent(new Event('mrmaa:billing-updated'));
  }catch(e){
   if(mounted.current){
    if(storeErrorCode(e)==='STORE_PURCHASE_CANCELLED'){setNotice('cancelled');return;}
    if(native==='apple' && storeErrorCode(e)==='STORE_ACCOUNT_MISMATCH' && before===operationRevision.current)clearDevicePreview(false);
    setError({cause:e});
   }
  }
  finally{
   operation.current=false;
   endAction();
   if(mounted.current){
    setBusy(false);
    setWorkingProduct('');
    if(productKey)requestAnimationFrame(()=>{
     if(mounted.current)(purchaseError.current || summary.current)?.scrollIntoView?.({block:'start',behavior:'instant'});
    });
   }
  }
 };
 function announcePurchase(confirmedOwner: string | undefined, mode: 'test'|'live', managementReturn=false) {
  if((!mounted.current && !managementReturn) || !confirmedOwner)return;
  observedFirstCheckout.current=false;
  awaitingAppleUpdate.current=null;
  window.dispatchEvent(new CustomEvent('unomesa:subscription-purchased',{
   detail:{restaurantId,ownerId:confirmedOwner,provider:native,mode},
  }));
 }
 function openVerifiedApple(state:VerifiedAppleState, selectedProduct?:string, managementReturn=false) {
  if(state.status!=='active' || state.can_checkout!==false || !(Date.parse(state.ends_at)>Date.now()))return;
  if(selectedProduct && state.productId!==selectedProduct)return;
  if(state.mode==='test' && (state.sandboxAccessPending || !(Date.parse(state.sandboxAccessUntil||'')>Date.now())))return;
  announcePurchase(ownerId,state.mode,managementReturn);
 }
 async function verify(items:any[], requestedProduct?:string, attempt?:string, recoveringHandoff=false, scopedRestore=false, explicitApple?: ExplicitAppleCheck, checkout?: CheckoutConfirmation) {
  let verified=false,active=false,scheduled=false,pending=false,cancelled=false;
  let confirmedMode: 'test'|'live'|undefined;
  let allEnded=true,recoveredCurrent=false;
  let ownershipError: unknown;
  let rejectedReceipt: AppleReceipt | undefined;
  let chosenApple: VerifiedAppleState | null = null;
  let restoreError: unknown;
  let savedReceiptError: unknown;
  let resolvedSavedReceipt=false;
  const restoredCheckoutModes=new Set<'test'|'live'>();
  let endedReceiptNotice: BillingNotice | undefined;
  let ignoredEndedHistory=false;
  let unsettledTestReceipt: AppleReceipt | undefined;
  let awaitingAccessReceipt: AppleReceipt | undefined;
  for(const item of items){
   if(!mounted.current)return;
   const savedItem=!!receipt && receipt.reference===item.reference;
   let itemAttempt=attempt || (savedItem&&!receipt.conflict?receipt.attempt:undefined);
   const settleTest=native==='apple' && explicitApple?.references.has(item.reference)===true;
   let result;
   try {
    const started=Date.now(), receiptLogin:{key?:string}={};
    const hint=native==='apple' ? requestedProduct || (savedItem?receipt.product:undefined) : undefined;
    for(let retry=0;;retry++){
     try {
      result=await api('verify',{reference:item.reference,...(itemAttempt?{attempt:itemAttempt}:{}),...(settleTest?{resolveExpiredSandbox:true}:{})},hint,receiptLogin);
      break;
     } catch(e) {
      if(settleTest && explicitApple?.synced && itemAttempt && storeErrorCode(e)==='STORE_NEEDS_RESTORE'){
       // The checkout intent expired. AppStore.sync independently returned this
       // exact receipt for this restaurant; reverify once as an explicit restore.
       itemAttempt=undefined;
       continue;
      }
      const retryCode=storeErrorCode(e);
      if(native!=='apple')throw e;
      const delay=appleReceiptRetryDelay(retryCode||'',!!(requestedProduct || savedItem),retry,Date.now()-started);
      if(delay===null)throw e;
      await new Promise(resolve=>setTimeout(resolve,delay));
      if(Date.now()-started>45000)throw e;
      if(!mounted.current)return;
     }
    }
   } catch(e){
    if(!mounted.current)return;
    const code=storeErrorCode(e);
    if(savedItem)savedReceiptError=e;
    if(code==='STORE_ACCOUNT_MISMATCH'){
     const conflict=native==='apple' ? appleChainReference(e) : undefined;
     if(conflict){
      const rejected={reference:item.reference,product:requestedProduct || (savedItem?receipt.product:undefined),attempt:itemAttempt,conflict};
      if(requestedProduct || savedItem)keepReceipt(rejected);
      else rejectedReceipt??=rejected;
     }
     if(!requestedProduct){ownershipError??=e;continue;}
     // A post-sheet ownership error can describe an older receipt. Keep the
     // exact reference and checkout so another tap cannot open a second sheet.
     if(!conflict && !(native==='apple' && appleCheckoutMismatch(e)))keepReceipt(null);
    }
    if(code==='STORE_PENDING'){pending=true;continue;}
    if(code==='STORE_PURCHASE_CANCELLED'){cancelled=true;continue;}
    if(!requestedProduct&&native==='apple'){restoreError??=e;continue;}
    throw e;
   }
   if(!mounted.current)return;
   // The store can confirm payment before this installation can supply the proof
   // needed to open the restaurant. Poll only the receipt just purchased.
   if(checkout && native==='apple' && supportsAppleDeviceProof() && result.verified===true &&
      result.mode==='test' && result.status==='active' && result.sandboxAccessPending===true &&
      result.sandboxAccessReason!=='access_setup' && result.originalTransactionId){
    for(const delay of [450,1200]){
     if(['UM-AP-SESSION-LOGIN','UM-AP-SESSION-ELIGIBILITY'].includes(result.sandboxAccessDiagnostic))break;
     await new Promise(resolve=>setTimeout(resolve,delay));
     if(!mounted.current)return;
     let current;
     try{current=await api('status',{reference:item.reference});}
     catch{break;} // Preserve the receipt for a later reconciliation.
     if(!mounted.current)return;
     if(current?.verified!==true || current.provider!=='apple' || current.mode!=='test' ||
        current.originalTransactionId!==result.originalTransactionId || current.productId!==result.productId ||
        current.ends_at!==result.ends_at || current.status!=='active' || current.can_checkout!==false)break;
     if(current.sandboxAccessPending!==true && Date.parse(current.sandboxAccessUntil||'')>Date.now()){
      result={...result,sandboxAccessPending:false,sandboxAccessUntil:current.sandboxAccessUntil,
       finishSubmittedTransaction:current.finishSubmittedTransaction===false?false:result.finishSubmittedTransaction,
       sandboxAccessReason:undefined,sandboxAccessDiagnostic:undefined};
      break;
     }
     if(current.sandboxAccessDiagnostic)result={...result,sandboxAccessDiagnostic:current.sandboxAccessDiagnostic,sandboxAccessReason:current.sandboxAccessReason};
     if(current.sandboxAccessReason==='access_setup')break;
    }
   }
   if(!result.verified){
    // Apple confirmed this chain ended; another restaurant owns its history.
    // It cannot settle this owner's saved payment or authorize access.
    if((result.reason==='expired_foreign_sandbox_history' || result.reason==='unrelated_ended_sandbox_history') && !itemAttempt && !savedItem && !requestedProduct &&
       (scopedRestore || recoveringHandoff)){
     ignoredEndedHistory=true;
     continue;
    }
    if(result.reason==='expired_sandbox_transaction'){
     // Only an explicit action and an exact, independently authorized reference
     // may acknowledge a terminal sandbox transaction without an entitlement.
     if(!settleTest || result.verified!==false || result.mode!=='test' || typeof item.reference!=='string' || !/^\d{1,40}$/.test(item.reference) ||
        result.finishReference!==item.reference){
      const problem=new StoreBillingError('STORE_UNAVAILABLE');
      if(requestedProduct)throw problem;
      if(savedItem)savedReceiptError=problem;
      restoreError??=problem;
      continue;
     }
     try{await storeRequest('finish',{reference:item.reference});}
     catch{unsettledTestReceipt??={reference:item.reference,endedTest:true};}
     if(savedItem)resolvedSavedReceipt=true;
     if(endedReceiptNotice!=='superseded')endedReceiptNotice='settledTest';
     continue;
    }
    if(recoveringHandoff){
     if(result.reason==='expired_before_binding'||result.reason==='handoff_prior_epoch'||result.reason==='archived_expired')continue;
     if(result.reason==='superseded'){setNotice('superseded');return 'held';}
     throw new StoreBillingError('STORE_UNAVAILABLE');
    }
    if(scopedRestore){
     if(['expired_before_binding','archived_expired','handoff_prior_epoch'].includes(result.reason))endedReceiptNotice??='expired';
     else if(result.reason==='superseded')endedReceiptNotice='superseded';
     else restoreError??=new StoreBillingError('STORE_APPLE_SYNC_PENDING');
     continue;
    }
    if((requestedProduct || savedItem) && native==='apple'){
     if(result.reason==='expired_before_binding'||result.reason==='superseded'||result.reason==='handoff_prior_epoch'||result.reason==='archived_expired'){
      keepReceipt(null);
      endedReceiptNotice=result.reason==='superseded'?'superseded':'expired';
      if(requestedProduct){setNotice(endedReceiptNotice);return;}
      continue;
     }
     throw new StoreBillingError('STORE_APPLE_SYNC_PENDING');
    }
    continue;
   }
   if(native==='apple'){
    const state=verifiedAppleState(result,item.reference);
    if(!state){
     const error=new StoreBillingError('STORE_UNAVAILABLE');
     if(savedItem)savedReceiptError=error;
     if(requestedProduct)throw error;
     restoreError??=error;continue;
    }
    if(savedItem)resolvedSavedReceipt=true;
    const newer=chosenApple?.status===state.status&&Date.parse(state.ends_at)>Date.parse(chosenApple.ends_at);
    if(!chosenApple||(chosenApple.status!=='active'&&state.status==='active')||newer){
     chosenApple=state;
     showVerified(state);
    }
    // The entitlement is durable. A lost finish acknowledgement is retried
    // by the native unfinished-transaction flow without asking for payment.
    if(state.finishSubmittedTransaction!==false)void storeRequest('finish',{reference:item.reference}).catch(()=>{});
    else recoveredCurrent=true;
   } else await storeRequest('finish',{reference:item.reference});
   const accessIncomplete = native==='apple' && result.mode==='test' && result.sandboxAccessPending===true;
   if(accessIncomplete && requestedProduct && (checkout || (savedItem && receipt.checkout))){
    awaitingAccessReceipt={reference:item.reference,product:requestedProduct,attempt:itemAttempt,checkout:checkout||receipt?.checkout};
   }
   if(!accessIncomplete && !savedItem && native==='apple' && explicitApple?.synced &&
      (explicitApple.references.has(item.reference)||explicitApple.currentReference===item.reference) &&
      receipt?.checkout && receipt.checkout.checkoutOwnerId===ownerId){
    const restoredMode=purchasedMode(result,receipt.checkout,native);
    if(restoredMode)restoredCheckoutModes.add(restoredMode);
   }
   if(checkout && !accessIncomplete)confirmedMode ??= purchasedMode(result,checkout,native);
   verified=true;
   allEnded &&= result.can_checkout===true;
   active ||= result.status==='active';
   scheduled ||= !!scheduledPlan(result) && (!requestedProduct || result.scheduledProductId===requestedProduct);
  }
  if(!mounted.current)return;
  if(unsettledTestReceipt){
   keepReceipt(unsettledTestReceipt);
   if(!verified)clearDevicePreview();
   throw new StoreBillingError('STORE_APPLE_FINISH_RETRY');
  }
  if(!verified){
   if(restoreError)throw restoreError;
   if(pending){setNotice('pending');return 'pending';}
   if(cancelled){if(requestedProduct)keepReceipt(null);setNotice('cancelled');return;}
   if(ownershipError){
    if(!receipt && rejectedReceipt)keepReceipt(rejectedReceipt);
    throw ownershipError;
   }
   if(endedReceiptNotice){
    if(endedReceiptNotice==='settledTest' || (scopedRestore && endedReceiptNotice==='expired')){
     // All synchronized references ended, including any historical fallback.
     clearDevicePreview();
     if(!receipt || resolvedSavedReceipt || (scopedRestore&&(receipt.conflict||receipt.endedTest)))keepReceipt(null);
    }
    setNotice(endedReceiptNotice);
    return scopedRestore && endedReceiptNotice==='superseded'?'held':scopedRestore && ignoredEndedHistory?'historical':'ended';
   }
   if(ignoredEndedHistory && scopedRestore){
    clearDevicePreview();
    setNotice('available');
    return 'historical';
   }
   if(recoveringHandoff)return 'ended';
   throw new StoreBillingError('STORE_NO_PURCHASES');
  }
  // An explicit, scoped sync can replace a rejected chain with independently
  // verified proof for this restaurant. A pending purchase still needs its own receipt.
  const replacedConflict=scopedRestore && !!(receipt?.conflict||receipt?.endedTest) && (!savedReceiptError || !!appleChainReference(savedReceiptError)) &&
   (active || (allEnded && !pending && !savedReceiptError && !restoreError && !ownershipError && endedReceiptNotice!=='superseded'));
  const savedMismatch=appleCheckoutMismatch(savedReceiptError);
  const verifiedReplacement=savedMismatch==='test'?restoredCheckoutModes.has('test'):
   savedMismatch==='either'&&restoredCheckoutModes.size>0;
  if(awaitingAccessReceipt)keepReceipt(awaitingAccessReceipt);
  else if(native==='apple'&&(!receipt||resolvedSavedReceipt||replacedConflict||verifiedReplacement))keepReceipt(null);
  if(savedReceiptError&&!resolvedSavedReceipt&&!verifiedReplacement&&!(replacedConflict && appleChainReference(savedReceiptError)))throw savedReceiptError;
  setNotice(scheduled?'scheduled':active?(recoveredCurrent?'recovered':'active'):'inactive');
  if(!active&&scopedRestore&&(restoreError||ownershipError||endedReceiptNotice==='superseded'))return 'held';
  if(!pending && confirmedMode && checkout)announcePurchase(checkout.checkoutOwnerId,confirmedMode);
  else if(!pending && explicitApple?.openRestaurant && chosenApple && !restoreError && !awaitingAccessReceipt &&
          (!receipt || resolvedSavedReceipt || replacedConflict || verifiedReplacement)){
   openVerifiedApple(chosenApple,explicitApple.selectedProduct);
  }
  if(scopedRestore && allEnded && ignoredEndedHistory && !pending)return 'historical';
  return pending?'pending':active?'active':allEnded?'ended':'held';
 }
 // StoreKit may return an old transaction from purchase and a different current
 // entitlement for this restaurant. Only the server can authorize that evidence.
 async function receiptPredatesCheckout(item:AppleReceipt) {
  if(!item.attempt || !item.checkout || item.checkout.checkoutOwnerId!==ownerId)return false;
  const history=await api('status',{reference:item.reference,historicalAttempt:item.attempt}).catch(()=>null);
  return mounted.current && history?.verified===false && history.priorToCheckout===true &&
   ['expired_foreign_sandbox_history','unrelated_ended_sandbox_history'].includes(history.reason);
 }
 async function recoverLocalApplePurchase(error:unknown,item:AppleReceipt,token?:string){
  const expiredAttempt=!!item.attempt && storeErrorCode(error)==='STORE_NEEDS_RESTORE';
  const mismatch=appleCheckoutMismatch(error);
  const checkCheckout=expiredAttempt || !!mismatch;
  if(!mounted.current || (!checkCheckout&&!appleChainReference(error)) || !supportsAppleStoreState() ||
     !item.checkout || item.checkout.checkoutOwnerId!==ownerId)return false;
  try{
   const accountToken=token || (await api('identity')).accountToken;
   if(!mounted.current||!accountToken)return false;
   const local=await storeRequest('current',{accountToken});
   const reference=local.reference;
   if(!mounted.current)return false;
   if(reference===undefined || reference===item.reference){
    // Only the server can establish that the entire signed sandbox subscription ended
    // before this specific checkout. A missing local entitlement alone proves nothing.
    if(checkCheckout && await receiptPredatesCheckout(item)){
     awaitingAppleUpdate.current={checkout:item.checkout,reference:item.reference};
     keepReceipt(null);
     setUnresolvedApple(false);
     setNotice('previousTestReceipt');
     return true;
    }
    if(!expiredAttempt || reference!==item.reference)return false;
   }
   if(typeof reference!=='string'||!/^\d{1,40}$/.test(reference))return false;
   const proof=await api('verify',{reference});
   const state=verifiedAppleState(proof,reference);
   if(!mounted.current||state?.status!=='active'||Date.parse(state.ends_at)<=Date.now())return false;
   if(mismatch==='test' && state.mode!=='test')return false;
   if(checkCheckout && (!purchasedMode(proof,item.checkout,'apple') ||
      (state.mode==='test' && (state.sandboxAccessPending || !(Date.parse(state.sandboxAccessUntil||'')>Date.now())))))return false;
   showVerified(state);
   keepReceipt(null);
   if(local.unfinished===true && state.finishSubmittedTransaction!==false)void storeRequest('finish',{reference}).catch(()=>{});
   setNotice(scheduledPlan(state)?'scheduled':'recovered');
   openVerifiedApple(state,item.product);
   return true;
  }catch{return false;}
 }
 async function checkReceipt(item:AppleReceipt,explicit=false){
  const checkout=explicit && item.checkout?.checkoutOwnerId===ownerId ? item.checkout : undefined;
  try {
   return await verify([item],item.product,item.attempt,false,false,explicit?{
    references:new Set([item.reference]),openRestaurant:true,selectedProduct:item.product,
   }:undefined,checkout);
  }catch(error){
   if(await recoverLocalApplePurchase(error,item))return;
   throw error;
  }
 }
 // A panel remount (including a browser refresh) resumes only this owner's
 // confirmed native reference. This effect never opens a payment sheet.
 useEffect(()=>{
  const saved=restoredReceipt.current;
  if(!saved||saved.conflict||saved.endedTest)return;
  restoredReceipt.current=null;
  void run(()=>checkReceipt(saved));
 },[]);
 // A StoreKit update can arrive after purchase() returned and its first check ended.
 // Use only a newly verified, currently accessible purchase for the same checkout.
 useEffect(()=>{
  const awaiting=awaitingAppleUpdate.current;
  const mismatch=appleCheckoutMismatch(error?.cause);
  const checkout=awaiting?.checkout || (mismatch ? receipt?.checkout : undefined);
  if(busy || checkingApple || operation.current || !appleState || appleState!==deviceApple)return;
  if(!checkout && observedFirstCheckout.current && !receipt && !error){
   openVerifiedApple(appleState);
   return;
  }
  if(!checkout || checkout.checkoutOwnerId!==ownerId ||
     appleState.reference===(awaiting?.reference ?? receipt?.reference) || ((awaiting || mismatch==='test') && appleState.mode!=='test') ||
     !purchasedMode(appleState,checkout,'apple') ||
     (appleState.mode==='test' && (appleState.sandboxAccessPending || !(Date.parse(appleState.sandboxAccessUntil||'')>Date.now()))))return;
  awaitingAppleUpdate.current=null;
  keepReceipt(null);
  setError(null);
  setNotice('active');
  openVerifiedApple(appleState,checkout.productId);
 },[appleState,deviceApple,checkingApple,busy,receipt,ownerId,error]);
 useEffect(()=>{
  if(native==='apple' && firstAppleHold)observedFirstCheckout.current=true;
 },[native,firstAppleHold]);
 async function checkAppleCheckout(token?:string) {
  if(!supportsAppleStoreState())throw new StoreBillingError('STORE_APPLE_SHEET_NOT_OPENED');
  const accountToken=token || (await api('identity')).accountToken;
  if(!accountToken)throw new StoreBillingError('STORE_NO_PURCHASES');
  const current=await storeRequest('current',{accountToken});
  if(!mounted.current)return;
  if(typeof current.reference!=='string' || !/^\d{1,40}$/.test(current.reference))return 'empty';
  return verify([{reference:current.reference}],undefined,undefined,false,true,{references:new Set(),openRestaurant:true});
 }
 async function restore(){
  const scoped=supportsAppleStoreState();
  // Snapshot the exact unfinished checkout before asking StoreKit to synchronize.
  // A normal restore remains available even when this checkout cannot be discarded.
  const inspection=inspectAppleCheckout ? await api('inspect_handoff',{provider:'apple',...(localFirstState==='armed'?{firstAppleSheet:true}:{})}).catch(()=>null) : null;
  const scope=inspection?.challenge && inspection.accountToken ? inspection : scoped?await api('identity'):{};
  if(scoped&&!scope.accountToken){clearDevicePreview();throw new StoreBillingError('STORE_NO_PURCHASES');}
  const args=scope.accountToken?{accountToken:scope.accountToken}:{};
  let result;
  let synced=false;
  try {result=await storeRequest('restore',args);synced=scoped&&!!scope.accountToken;}
  catch(error){
   const code=storeErrorCode(error);
   if(!scoped||!scope.accountToken||code==='STORE_PURCHASE_CANCELLED'||code==='STORE_ACCOUNT_MISMATCH')throw error;
   // AppStore.sync can fail even though StoreKit has a verified local transaction.
   const current=await storeRequest('current',args);
   if(typeof current.reference!=='string'||!/^\d{1,40}$/.test(current.reference))throw error;
   result={purchases:[{reference:current.reference}]};
  }
  if(result.pending){if(native==='apple')setUnresolvedApple(true);setNotice('pending');return;}
  if(scoped&&!Array.isArray(result.purchases))throw new StoreBillingError('STORE_UNAVAILABLE');
  const synchronizedPurchases:AppleReceipt[]=result.purchases||[];
  let purchases=synchronizedPurchases;
  let currentReference:string|undefined;
  if(synced && (firstAppleHold || receipt?.checkout) && !receipt?.conflict && !receipt?.endedTest){
   // Earlier clients could lose the returned reference after a token mismatch. A
   // current entitlement may also reach StoreKit separately from restore's list.
   const current=await storeRequest('current',args).catch(error=>{
    if(!synchronizedPurchases.length)throw error;
    return {};
   });
   if(!mounted.current)return;
   if(typeof current.reference==='string' && /^\d{1,40}$/.test(current.reference) &&
      !purchases.some(item=>item.reference===current.reference)){
    currentReference=current.reference;
    purchases=[...purchases,{reference:current.reference}];
   }
  }
  if(scoped&&(synced||purchases.length))setUnresolvedApple(purchases.length>0);
  const references=purchases.map((item:AppleReceipt)=>item?.reference);
  const canDiscard=synced&&purchases===synchronizedPurchases&&!!inspection?.challenge&&scope===inspection&&references.length<=20&&references.every((r:unknown)=>typeof r==='string'&&/^\d{1,40}$/.test(r));
  const explicitApple:ExplicitAppleCheck|undefined=scoped?{
   currentReference, references:new Set<string>(synced?synchronizedPurchases.map(item=>item.reference):[]),
   synced,openRestaurant:true,selectedProduct:receipt?.checkout?.productId,
  }:undefined;
  if(synced && receipt?.attempt && receipt.checkout?.checkoutOwnerId===ownerId && !receipt.conflict &&
     !receipt.endedTest && localFirstState!=='pending' && purchases.every(item=>item.reference===receipt.reference)){
   // A completed StoreKit sync found no separate payment for this account. Ignore
   // the saved reference only if Apple's signed history ended before this attempt.
   if(await receiptPredatesCheckout(receipt)){
    awaitingAppleUpdate.current=receipt.checkout ? {checkout:receipt.checkout,reference:receipt.reference} : null;
    keepReceipt(null);
    setUnresolvedApple(false);
    setNotice('previousTestReceipt');
    return;
   }
  }
  if(firstAppleHold && !purchases.length && (!receipt || receipt.conflict || receipt.endedTest)){
   setUnresolvedApple(localFirstState==='pending');
   if(localFirstState==='armed' && canDiscard && !receipt)setDiscard({challenge:inspection.challenge,references,evidence:'store_restore'});
   setNotice(localFirstState==='armed'?'firstAppleInterrupted':'firstApplePending');
   return;
  }
  if(synced&&!purchases.length){
   // An explicit scoped sync is authoritative even if the device previously
   // showed a sandbox plan. A still-unverified purchase retains its own receipt.
   clearDevicePreview();
   if(!receipt || receipt.conflict || receipt.endedTest){
    if(receipt)keepReceipt(null);
    if(canDiscard)setDiscard({challenge:inspection.challenge,references,evidence:'store_restore'});
    setNotice('available');
    return;
   }
  }
  if(synced && (!receipt || receipt.conflict || receipt.endedTest)){
   const state=await verify(purchases,undefined,undefined,false,true,explicitApple);
   if(mounted.current && (state==='ended' || state==='historical')){
    setUnresolvedApple(localFirstState==='pending');
    if(firstAppleHold)setNotice(localFirstState==='pending'?'firstApplePending':'firstAppleInterrupted');
   }
   if(canDiscard && mounted.current && state==='ended')setDiscard({challenge:inspection.challenge,references,evidence:'store_restore'});
   return;
  }
  // Sync may return a newer renewal or a different plan. Keep checking the
  // saved transaction itself before allowing another purchase for this login.
  if(receipt&&!purchases.some((item:AppleReceipt)=>item.reference===receipt.reference)){
   await verify([...purchases,receipt],undefined,undefined,false,false,explicitApple);
  }else await verify(purchases,undefined,undefined,false,false,explicitApple);
 }
 async function checkHistory(){
  if(!recoverAppleCheckout||unresolvedApple)return;
  const inspection=await api('inspect_handoff',{provider:'apple',...(localFirstState==='armed'?{firstAppleSheet:true}:{})});
  if(typeof inspection.challenge!=='string'||!inspection.challenge)throw new StoreBillingError('STORE_BUSY');
  if(mounted.current)setDiscard({challenge:inspection.challenge,references:[],evidence:'owner_checked_history'});
 }
 async function discardCheckout(){
  if(!discard||!noPayment||!recoverAppleCheckout||unresolvedApple)return;
  const manual=discard.evidence==='owner_checked_history';
  if(manual&&!historyChecked)return;
  const result=await api('abandon_handoff',{...discard,provider:'apple',...(localFirstState==='armed'?{firstAppleSheet:true}:{}),confirmedNoPayment:true,...(manual?{confirmedHistoryChecked:true}:{})});
  if(result.released!==true)throw new StoreBillingError('STORE_BUSY');
  setFirstAppleRecovery(null);setNotice('abandoned');
 }
 async function manage(otherSandboxSubscription=false,selectedProduct?:string){
  // Play returns as soon as its external activity opens; iOS resolves when its management sheet closes.
  let startingSession:string|undefined;
  const currentSession=async()=>{
   const session=(await billingRead(supabase.auth.getSession())).data.session;
   if(!session?.access_token || session.user.id!==ownerId)throw new StoreBillingError('STORE_SIGN_IN');
   return {scope:sessionTokenId(session.access_token)||session.access_token,token:session.access_token};
  };
  if(native==='apple' && selectedProduct && ownerId && supportsAppleStoreState())
   startingSession=(await currentSession()).scope;
  returnPending.current=native==='google_play';
  try {
   await storeRequest('manage');
  } catch(error) {
   returnPending.current=false;
   if(native!=='apple')throw error;
   throw new StoreBillingError(otherSandboxSubscription||mode==='test'?'STORE_APPLE_MANAGE_SANDBOX':'STORE_APPLE_MANAGE');
  }
  if(native!=='apple' || otherSandboxSubscription)return;
  try{
   if(!startingSession || !selectedProduct){
    if(mounted.current){
     const state=await refresh();
     if(mounted.current)setNotice(refreshNotice(state));
    }
    return;
   }
   // Settings may be replaced while the sheet is open. Only the initiating login
   // and the selected, currently effective product can request restaurant navigation.
   const session=await currentSession();
   if(session.scope!==startingSession)return;
   invalidateAppleStoreState();
   const current=await readAppleStoreState({restaurantId,accessToken:session.token});
   if((await currentSession()).scope!==startingSession)return;
   if(mounted.current){
    if(current)showVerified(current);
    setNotice(refreshNotice(current||{verified:false,reason:'no_subscription'}));
   }
   if(current)openVerifiedApple(current,selectedProduct,true);
  }finally{
   if(!mounted.current){
    window.dispatchEvent(new Event('unomesa:apple-state-changed'));
    window.dispatchEvent(new Event('mrmaa:billing-updated'));
   }
  }
 }
 async function buy(item:any) {
  if(!canBuy)return;
  if(receipt){await checkReceipt(receipt);return;}
  awaitingAppleUpdate.current=null;
  const groupCheck=supportsApplePurchasePreflight();
  let prepared;
  try{
   prepared=await api('prepare',{plan:item.plan,cycle:item.cycle,branches:item.branches||branches,...(groupCheck?{appleOwnershipHints:true}:{}),...(native==='apple'?{firstAppleSheet:true}:{}),...(native==='google_play'?{firstPlayAttempt:true}:{}),...(deviceApple?{reference:deviceApple.reference}:{})});
  }catch(error){
   const conflict=appleChainReference(error);
   if(mounted.current && deviceApple && conflict)keepReceipt({reference:deviceApple.reference,conflict});
   throw error;
  }
  if(!mounted.current)return;
  if(prepared.replacementMode==='without_proration'&&!window.confirm(en?`Your capacity will change to ${item.branches} locations when you confirm the purchase. Google Play will charge the lower price at your next renewal. Continue?`:`Su capacidad cambiará a ${item.branches} locales al confirmar la compra. Google Play cobrará la tarifa menor en la siguiente renovación. ¿Continuar?`))return;
  const attempt=typeof prepared.attempt==='string'?prepared.attempt:undefined;
  const handoff=typeof prepared.switchStartedAt==='string'?{switchStartedAt:prepared.switchStartedAt,attempt}:null;
  const guardedFirstApple=native==='apple' && prepared.firstAppleSheet===true;
  if(native==='apple' && prepared.restoreFirstApple===true){
   // An empty StoreKit queue on one device cannot disprove an approval still
   // pending on another. Reconcile the receipts without opening a second sheet.
   const armed=prepared.firstAppleState==='armed';
   if(!armed || !prepared.firstAppleRetryAt)setFirstAppleRecovery({scope:firstScope,state:armed?'armed':'pending'});
   const outcome=await checkAppleCheckout(prepared.accountToken);
   if(!mounted.current)return;
   if(outcome==='empty' || outcome==='ended' || outcome==='historical'){
    setUnresolvedApple(!armed);setNotice(armed?'firstAppleInterrupted':'firstApplePending');
   }else if(outcome==='active')setFirstAppleRecovery(null);
   return;
  }
  if(guardedFirstApple){
   if(!attempt || (await api('arm_first_apple',{attempt})).changed!==true)throw new StoreBillingError('STORE_BUSY');
   if(!mounted.current){await api('cancel_first_apple',{attempt});return;}
  }
  if(handoff){
   if(!attempt)throw new StoreBillingError('STORE_UNAVAILABLE');
   if(prepared.resumed===true){
    // Recovery reads the current store before opening a second native sheet.
    // Every reference still goes through the authenticated restaurant verifier.
    let recovery;
    try {
     let previous;
     if(supportsAppleStoreState()){
      const current=await storeRequest('current',{accountToken:prepared.accountToken});
      previous={purchases:current.reference?[{reference:current.reference}]:[]};
     }else if(native==='apple')throw new StoreBillingError('STORE_APPLE_SHEET_NOT_OPENED');
     else previous=await storeRequest('restore',{accountToken:prepared.accountToken});
     if(!Array.isArray(previous.purchases)&&!previous.pending)throw new StoreBillingError('STORE_UNAVAILABLE');
     if(!mounted.current)return;
     if(native==='apple'&&(previous.pending||previous.purchases?.length))setUnresolvedApple(true);
     recovery=previous.pending?'pending':await verify(previous.purchases||[],undefined,undefined,true,false,
      native==='apple'?{references:new Set(),openRestaurant:true,selectedProduct:item.productId}:undefined);
     if(native==='apple'&&recovery==='ended')setUnresolvedApple(false);
    }catch(error){
     // This new sheet has not been armed. Close only its unused nonce; an older
     // attempt may still complete on another device.
     await api('release_handoff',handoff).catch(()=>{});
     if(mounted.current)await reload();
     throw error;
    }
    if(recovery==='pending'){await api('pending_handoff',handoff);setNotice('pending');return;}
    if(recovery!=='ended'){
     await api('release_handoff',handoff).catch(()=>{});
     return;
    }
   }
   if(!mounted.current)return;
   const armed=await api('arm_handoff',handoff);
   if(armed.armed!==true)throw new StoreBillingError('STORE_UNAVAILABLE');
  }
  if(!mounted.current)return;
  const groupedApple = groupCheck && !!attempt;
  async function releaseUnopenedSheet() {
   if(guardedFirstApple){
    if((await api('cancel_first_apple',{attempt})).changed!==true)throw new StoreBillingError('STORE_BUSY');
    return;
   }
   const released=handoff ? await api('release_handoff',handoff) : await api('release_intent',{attempt});
   if(released.released!==true)throw new StoreBillingError('STORE_BUSY');
  }
  const {checkoutOwnerId,checkoutStartedAt,...purchaseArguments}=prepared;
  const checkout={checkoutOwnerId,checkoutStartedAt,productId:item.productId,plan:item.plan,cycle:item.cycle,branches:item.branches||branches};
  let result;
  try {result=await storeRequest('purchase',groupedApple?{...purchaseArguments,recoverAppleOwned:true}:purchaseArguments);}
  catch(error){
   // Only the native purchase response can prove a preflight rejection. Never
   // infer it from a localized message, timeout, or later server verification.
   const didNotOpen=error instanceof StoreBillingError && (
    (supportsAppleStoreState() && ['STORE_NEEDS_RESTORE','STORE_BUSY','STORE_ITEM_UNAVAILABLE','STORE_INVALID_REQUEST'].includes(error.code)) ||
    (native==='apple' && ['STORE_APPLE_PURCHASE_NOT_ALLOWED','STORE_APPLE_LOCAL_TEST'].includes(error.code)) ||
    (groupedApple && ['STORE_APPLE_GROUP_CONFLICT_TEST','STORE_APPLE_GROUP_CONFLICT_LIVE','STORE_APPLE_GROUP_UNKNOWN','STORE_APPLE_BILLING_RETRY','STORE_APPLE_ALREADY_ACTIVE'].includes(error.code)) ||
    (native==='google_play' && handoff!==null && error.code==='STORE_PLAY_SHEET_NOT_OPENED')
   );
   if(didNotOpen && attempt){
    try {
     await releaseUnopenedSheet();
    }finally{if(mounted.current)await reload();}
    if(error.code==='STORE_NEEDS_RESTORE')throw new StoreBillingError('STORE_APPLE_SHEET_NOT_OPENED');
    throw error;
   }
   if((guardedFirstApple||handoff)&&mounted.current)await reload();
   throw error;
  }
  if(result.existingOwned===true){
   // The native response comes from the pre-sheet check. A prior receipt must
   // never be submitted as a new transaction for the checkout we just opened.
   const reference=result.purchases?.[0]?.reference;
   if(!groupedApple||result.purchases?.length!==1||typeof reference!=='string'||!/^\d{1,40}$/.test(reference)||result.pending||result.cancelled){
    throw new StoreBillingError('STORE_APPLE_GROUP_UNKNOWN');
   }
   try{
    await releaseUnopenedSheet();
    if(!mounted.current)return;
    const verified=verifiedAppleState(await api('status',{reference}),reference);
    if(!verified || verified.status!=='active' || Date.parse(verified.ends_at)<=Date.now()){
     throw new StoreBillingError('STORE_APPLE_ALREADY_ACTIVE');
    }
    if(!mounted.current)return;
    showVerified(verified);
    if(verified.finishSubmittedTransaction!==false)void storeRequest('finish',{reference}).catch(()=>{});
    setNotice(scheduledPlan(verified)?'scheduled':'recovered');
    openVerifiedApple(verified,item.productId);
   }finally{if(mounted.current)await reload();}
   return;
  }
  if(result.pending){
   if(guardedFirstApple){
    // If this request fails, the armed hold already protects other stores.
    await api('pending_first_apple',{attempt});
    if(mounted.current){setFirstAppleRecovery({scope:firstScope,state:'pending'});setUnresolvedApple(true);setNotice('firstApplePending');}
    return;
   }
   if(native==='apple')setUnresolvedApple(true);
   if(handoff){
    const reference=native==='google_play'&&typeof result.pendingReference==='string'?result.pendingReference:null;
    const state=await api('pending_handoff',{...handoff,...(reference?{reference}:{})});
    if(state.verified===true){
     setNotice(state.status==='active'?'active':refreshNotice(state));
     const confirmed=reference && state.pending===false && purchasedMode(state,checkout,native);
     if(confirmed)announcePurchase(checkout.checkoutOwnerId,confirmed);
     return;
    }
    if(state.reason==='pending_purchase_cancelled'){setNotice('cancelled');return;}
   }
   setNotice('pending');return;
  }
  if(result.cancelled){
   if(guardedFirstApple){
    if((await api('cancel_first_apple',{attempt})).changed!==true)throw new StoreBillingError('STORE_NEEDS_RESTORE');
   }else if(handoff){
    try {
     const release=await api('release_handoff',handoff);
     if(release.released!==true)throw new StoreBillingError('STORE_NEEDS_RESTORE');
    }
    catch(error){await reload();throw error;}
   } else if(native==='apple'&&attempt)void api('release_intent',{attempt}).catch(()=>{ /* The bounded checkout hold also expires server-side. */ });
   setNotice('cancelled');return;
  }
  if(!mounted.current)return;
  if(native==='apple'){
   const reference=result.purchases?.[0]?.reference;
   if(typeof reference==='string'&&/^\d{1,40}$/.test(reference))keepReceipt({reference,product:item.productId,attempt,checkout});
  }
  try{
   await verify(result.purchases||[],item.productId,attempt,false,false,
    {references:new Set((result.purchases||[]).map((p:AppleReceipt)=>p.reference))},
    checkout);
  }catch(error){
   const reference=result.purchases?.[0]?.reference;
   if(typeof reference==='string' && result.purchases.length===1 &&
      await recoverLocalApplePurchase(error,{reference,product:item.productId,attempt,checkout},prepared.accountToken))return;
   throw error;
  }
 }
 const diagnostic=appleOwnershipConflict(error?.cause) || receipt?.conflict || readConflict;
 const groupIssue=error&&storeErrorCode(error.cause);
 const showTestFlightHelp=groupIssue==='STORE_APPLE_GROUP_CONFLICT_TEST'||diagnostic==='UM-AP-CHAIN-TEST'||diagnostic==='UM-AP-CHAIN-OTHER-TEST'||diagnostic==='UM-AP-CLAIM-TEST';
 const showOwnershipHelp=native==='apple' && (!!diagnostic || groupIssue==='STORE_APPLE_GROUP_CONFLICT_TEST' || groupIssue==='STORE_APPLE_GROUP_CONFLICT_LIVE');
 const sameStore=!!native&&native===provider;
 // Older bindings can precede a completed purchase. A verified period is necessary to label the account as paid.
 const checkoutOnly = !deviceApple && (hasSubscription===false || ((provider==='apple' || provider==='google_play') && canCheckout===true && !view.paid));
 const paidOrigin=deviceApple?'Apple App Store':checkoutOnly?previousSource:source;
 const paidActive = view.paid && !view.ended && account.can_write && account.subscription_status!=='cancelled';
 const management = paidOrigin ? subscriptionManagement(provider,native,shell) : null;
 const previousSubscription = endedSubscription || (deviceApple?.status==='cancelled' && deviceApple.can_checkout===true);
 const previousStoreLabel = provider==='apple' ? (en?'View Apple subscriptions':'Ver suscripciones de Apple')
  : provider==='google_play' ? (en?'View Google Play subscriptions':'Ver suscripciones de Google Play')
  : (en?'View previous payments':'Ver pagos anteriores');
 const canRestore=!!native&&(!firstAppleHold||native==='apple')&&(pendingStore?native===pendingStore:(!provider||sameStore));
 const canCancel=management?.kind==='native' && paidActive && !account.billing_cancel_at_period_end;
 const checkingPayment=firstAppleHold && native==='apple' && !receipt && supportsAppleStoreState();
 const changingStorePlan = !grantPending && sameStore && !canCheckout && !endedSubscription && !checkoutOnly && !pendingHandoff;
 const changeWithApple = changingStorePlan && provider==='apple';
 let storeActionLabel = en?'Subscribe':'Suscribirse';
 if(resumeCheckout)storeActionLabel=en?'Resume payment':'Continuar el pago';
 else if(changeWithApple)storeActionLabel=en?'Change in App Store':'Cambiar en App Store';
 else if(changingStorePlan)storeActionLabel=en?'Change package':'Cambiar paquete';
 const nextApplePlan = deviceApple && scheduledPlan(deviceApple)
  ? STORE_CATALOG.find(item=>item.apple===deviceApple.scheduledProductId) : undefined;
 const statusLabel = subscriptionLabel(account,deviceApple?{has_subscription:true,can_switch_provider:deviceApple.can_checkout}:billingSource,en);
 const requestedPlan=receipt?.product && STORE_CATALOG.find(item=>item.apple===receipt.product);
 const visibleNotice=(notice==='firstAppleInterrupted'&&!firstAppleHold) ||
  (notice==='previousTestReceipt'&&(deviceApple || localFirstState==='pending')) ? null:notice;
 const firstAppleMessage=boundedFirstSheet && native==='apple'
  ? (en?'Checking with Apple. If you did not approve a payment, you can try again when this attempt expires.':'Estamos comprobando el pago con Apple. Si no lo aprobaste, podrás volver a intentarlo al vencer este intento.')
  : billingNotices[localFirstState==='armed'?'firstAppleInterrupted':'firstApplePending'][en?1:0];
 const cycles=['month','year'].filter(c=>products.some(p=>p.cycle===c));
 const visibleCycle=cycles.includes(cycle)?cycle:cycles[0];
 const missingAppleProducts=native==='apple' && products.length>0 &&
  STORE_CATALOG.some(item=>item.branches===branches && !products.some(product=>product.productId===item.apple));
 const isCurrent=(item:any)=>sameStore && !canCheckout && paidActive &&
  item.plan===account.plan_code && item.cycle===account.billing_cycle && item.branches===(account.branch_capacity||1);

 // A foreground check can discover a purchase made since the last view.
 // Keep any checkout in progress mounted, but don't show an expired previous
 // provider as the current plan while checking for its replacement.
 if(checkingApple && endedSubscription && !busy && !receipt)return <p role="status">{en?'Checking your subscription…':'Comprobando tu suscripción…'}</p>;

 // The restricted screen already describes an expired trial. Do not show the
 // trial's default Advanced plan as though it were a selected subscription.
 const simplePicker=applePicker&&!provider&&!paidOrigin&&!previousSource&&!firstAppleHold&&!pendingHandoff&&
  !receipt&&!view.paid&&!trialDays&&!account.billing_current_period_end&&account.subscription_status==='trialing';
 const statusOnly=applePicker&&!readConflict&&['STORE_APPLE_NETWORK','STORE_TIMEOUT','STORE_BILLING_READ_TIMEOUT','STORE_UNAVAILABLE','STORE_APPLE_SYNC_PENDING','STORE_APPLE_LOOKUP'].includes(storeErrorCode(appleReadError?.cause)||'');
 return <section className={styles.panel} aria-busy={busy} data-apple-picker={applePicker||undefined}>
  {!simplePicker&&<>
  <h2>{en?'Your subscription':'Su suscripción'}</h2>
  <div className={styles.summary} ref={summary}>
   <strong>{planFor(account.plan_code).name}{account.branch_capacity>1?` · ${account.branch_capacity} ${en?"locations":"sucursales"}`:""}</strong>
   <span>{statusLabel}</span>
   {trialDays>0&&<p><b>{trialDaysText(trialDays,en)}</b></p>}
   {receipt&&!accessPending&&!receipt.conflict&&!receipt.endedTest&&<p role="status">{!busy ? (en?'Your purchase still needs verification. Select Check purchase to retry.':'Tu compra sigue pendiente de verificación. Pulsa Verificar compra para reintentar.') : requestedPlan
    ? (en?`Verifying your ${requestedPlan.name} purchase.`:`Verificando tu compra de ${requestedPlan.name}.`)
    : (en?'Verifying your Apple purchase.':'Verificando tu compra de Apple.')}</p>}
   {paidOrigin&&<p>{checkoutOnly||previousSubscription?(en?'Previous subscription: ':'Suscripción anterior: '):(en?'Purchased through: ':'Contratada en: ')}<b>{paidOrigin}</b>{mode==='test'&&!checkoutOnly?(en?' · Sandbox purchase':' · Compra de prueba'):''}</p>}
   {pendingHandoff&&pendingName&&<p>{billingSource.payment_pending?(en?`${pendingName} reported a pending payment.`:`${pendingName} informó de un pago pendiente.`):(en?`Checkout started with ${pendingName}.`:`Iniciaste una compra con ${pendingName}.`)} {(pendingStore==='lemon_squeezy'||pendingStore==='stripe')
     ? (en?'If you already paid, refresh the status.':'Si ya pagaste, actualiza el estado.')
     : (en?'If you approved the payment, check its status on the device you used.':'Si aprobaste el pago, comprueba el estado en el dispositivo que usaste.')}</p>}
   {endedSubscription&&source&&(!shell||sameStore)&&<p>{en?`Renew this restaurant’s subscription with ${source}.`:`Renueva la suscripción de este restaurante con ${source}.`}</p>}
   {account.subscription_status==='past_due'&&Date.parse(account.grace_ends_at||'')>Date.now()&&<p>{en?'Grace period ends: ':'Fin del período de gracia: '}{new Date(account.grace_ends_at).toLocaleDateString(en?'en-US':'es-GT')}</p>}
   {view.end!==null&&<p>{view.ended?(en?'Period ended: ':'El período terminó el '):(en?'Period ends: ':'Fin del período: ')}<time dateTime={new Date(view.end).toISOString()}>{deviceApple?.mode==='test'
    ? new Date(view.end).toLocaleString(en?'en-US':'es-GT',{dateStyle:'medium',timeStyle:'short'})
    : new Date(view.end).toLocaleDateString(en?'en-US':'es-GT')}</time></p>}
   {nextApplePlan&&<p>{en?'Next renewal: ':'Próxima renovación: '}<b>{planFor(nextApplePlan.plan).name}</b>{' · '}{nextApplePlan.cycle==='month'?(en?'Monthly':'Mensual'):(en?'Annual':'Anual')}{nextApplePlan.branches>1&&` · ${nextApplePlan.branches} ${en?'locations':'sucursales'}`}</p>}
   {paidActive&&account.billing_cancel_at_period_end&&<p>{en?'Automatic renewal is off. Access continues until the paid period ends.':'Renovación automática desactivada. El acceso continúa hasta terminar el período pagado.'}</p>}
  </div>
  </>}
  {firstAppleHold&&!visibleNotice&&!error&&<p role="status" className={styles.notice}>{native==='apple'
   ? firstAppleMessage
   : (en?'There is an unfinished Apple checkout for this restaurant. Check its status on the iPhone or iPad you used.':'Hay un pago de Apple pendiente de confirmar. Consulta su estado en el iPhone o iPad que usaste.')}</p>}
  {canRecoverApple&&appleReadError&&(!deviceApple||readConflict)&&!receipt&&!error&&<p role="status">
   {statusOnly ? (en?'Apple has not confirmed your subscription status. If you already paid, check your purchase before subscribing.':'Apple aún no confirma el estado de tu suscripción. Si ya pagaste, consulta tu compra antes de suscribirte.') : appleStatusMessage(appleReadError.cause,en)}{' '}
   <button type="button" className="secondary" disabled={busy||checkingApple} onClick={()=>{
     invalidateAppleStoreState();
     if(applePicker)window.dispatchEvent(new Event('unomesa:apple-state-changed'));
     else void reload();
    }}>
    {checkingApple?(en?'Checking…':'Consultando…'):applePicker?(en?'Refresh status':'Actualizar estado'):(en?'Retry':'Reintentar')}
   </button>
  </p>}
  {receipt?.endedTest&&!error&&!busy&&<p role="status" className={styles.notice}>{storeErrorMessage(new StoreBillingError('STORE_APPLE_FINISH_RETRY'),en)}</p>}
  {receipt?.conflict&&!error&&!busy&&<p role="alert" className={styles.error}>{appleChainMessage(receipt.conflict,en)}</p>}
  {error&&<p role="alert" className={styles.error} ref={purchaseError}>{native==='apple'&&!receipt&&!checkingPayment&&storeErrorCode(error.cause)==='STORE_APPLE_LOOKUP'
    ? appleStatusMessage(error.cause,en) : storeErrorMessage(error.cause,en)}</p>}
  {visibleNotice&&!(accessPending&&(visibleNotice==='active'||visibleNotice==='recovered'))&&<p role="status" className={styles.notice}>{visibleNotice==='firstAppleInterrupted'?firstAppleMessage:billingNotices[visibleNotice][en?1:0]}</p>}
  {native==='apple' && groupIssue && ['STORE_APPLE_GROUP_CONFLICT_TEST','STORE_APPLE_GROUP_CONFLICT_LIVE','STORE_APPLE_GROUP_UNKNOWN','STORE_APPLE_BILLING_RETRY','STORE_APPLE_ALREADY_ACTIVE'].includes(groupIssue) && management?.kind!=='native'&&
   <button type="button" className="secondary" disabled={busy} onClick={()=>void run(()=>manage(groupIssue==='STORE_APPLE_GROUP_CONFLICT_TEST'))}>{en?'View Apple subscriptions':'Ver suscripciones de Apple'}</button>}
  {accessPending&&<p role="status">{setupForAccess
   ? (en?'Apple confirmed your purchase. UnoMesa needs a server configuration update to activate access. Give support the code UM-AP-SESSION-SETUP, then select Retry access.':'Apple confirmó tu compra. UnoMesa necesita actualizar la configuración del servidor para activar el acceso. Comparte el código UM-AP-SESSION-SETUP con soporte y después pulsa Reintentar acceso.')
   : updateForAccess
   ? (en?'Apple confirmed your purchase. Update UnoMesa in TestFlight and reopen it to access your restaurant.':'Apple confirmó tu compra. Actualiza UnoMesa en TestFlight y vuelve a abrir la app para entrar a tu restaurante.')
   : (en?'Apple confirmed your purchase. Access is still pending. Retry access without paying again.':'Apple confirmó tu compra. El acceso sigue pendiente. Reintenta el acceso sin volver a pagar.')}{sessionAction && !setupForAccess && <span> {sessionAction} ({sessionCode})</span>}</p>}
  {!account.is_owner?<p>{en?'Only the restaurant owner can manage billing.':'Solo el propietario del restaurante puede gestionar los pagos.'}</p>:account.trial_exempt?<p>{en?'This account does not require a paid subscription.':'Esta cuenta no requiere una suscripción de pago.'} {native==='apple'&&(en?'Your restaurant has complimentary access, so purchasing is disabled.':'Tu restaurante tiene acceso de cortesía, por lo que la compra está deshabilitada.')}</p>:<>
   {checkoutOnly&&!sameStore&&!pendingHandoff&&!endedSubscription&&source&&<p>{en?`No paid subscription has been verified. Open UnoMesa on the device where you started checkout with ${source} to retry or restore a purchase.`:`Todavía no se ha verificado una suscripción de pago. Abre UnoMesa en el dispositivo donde iniciaste la compra con ${source} para reintentar o restaurarla.`}</p>}
   {source&&paidOrigin&&<p>{ORIGINAL_PROVIDER_NOTICE[en?1:0]}</p>}
   {(provider==='lemon_squeezy'||provider==='stripe')&&shell&&<p>
    <span>{en?'This subscription is managed on the UnoMesa website.':'Esta suscripción se administra desde la web de UnoMesa.'}</span>
    {native==='apple' && <span>{en?' New Apple purchases are unavailable for this restaurant.':' Las compras con Apple están deshabilitadas para este restaurante.'}</span>}
   </p>}
   {provider==='google_play'&&native==='apple'&&<p>{en?'Google Play is this restaurant’s original store. New Apple purchases are unavailable for this restaurant.':'Google Play es la tienda original de este restaurante. Las compras con Apple están deshabilitadas para este restaurante.'}</p>}
   <div className={styles.actions}>
    {changingStorePlan&&paidActive&&<button type="button" className="primary" disabled={busy} onClick={()=>{if(changeWithApple)void run(manage);else plans.current?.focus();}}>{en?'Change plan':'Cambiar plan'}</button>}
    {management?.kind==='native'&&<button type="button" className="secondary"  disabled={busy} onClick={()=>void run(manage)}>{previousSubscription?previousStoreLabel:canCancel?(en?'Cancel subscription':'Cancelar suscripción'):(en?'Manage subscription':'Gestionar suscripción')}</button>}
    {management?.kind==='link'&&<a className="secondary" target="_blank" rel="noopener noreferrer" href={management.href} onClick={()=>{returnPending.current=true;}}>{previousSubscription?previousStoreLabel:(provider==='lemon_squeezy'||provider==='stripe')?(en?'Manage on the website':'Gestionar en la web'):provider==='apple'?(en?'Manage with Apple':'Gestionar con Apple'):(en?'Manage with Google Play':'Gestionar con Google Play')}</a>}
    {receipt&&!receipt.conflict&&!receipt.endedTest&&<button type="button" className="primary" disabled={busy} onClick={()=>void run(()=>checkReceipt(receipt,true))}>{accessPending?(en?'Retry access':'Reintentar acceso'):(en?'Check purchase':'Verificar compra')}</button>}
    {checkingPayment&&<button type="button" className="secondary" disabled={busy} onClick={()=>void run(async()=>{
     const result=await checkAppleCheckout();
     if(mounted.current && result==='empty')setNotice(localFirstState==='pending'?'firstApplePending':'firstAppleInterrupted');
    })}>{en?'Check purchase':'Verificar compra'}</button>}
    {provider&&(sameStore||!shell)&&(!checkoutOnly||pendingHandoff)&&!checkingPayment&&!(accessPending&&receipt)&&<button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const r=await refresh();if(mounted.current)setNotice(refreshNotice(r));})}>{accessPending?(en?'Retry access':'Reintentar acceso'):(en?'Refresh status':'Actualizar estado')}</button>}
   </div>
   {shell&&!native&&<p>{en?'Update UnoMesa to purchase or restore subscriptions in this store.':'Actualice UnoMesa para comprar o restaurar suscripciones en esta tienda.'}</p>}
  </>}
  {showCatalog&&<div className={styles.panel} ref={plans} tabIndex={-1} aria-busy={catalogLoading}>
   {simplePicker?<h2>{en?'Available plans':'Planes disponibles'}</h2>:<h3>{en?'Available plans':'Planes disponibles'}</h3>}
   {native==='apple' ? <fieldset className={styles.locationPicker} disabled={busy}>
    <legend>{en?'Locations in the package':'Sucursales del paquete'}</legend>
    <div className={styles.cycles}>
     {[1,2,3,4].map(count=><button key={count} type="button" aria-pressed={branches===count}
      aria-label={en?(count===1?'1 location':count+' locations'):(count===1?'1 sucursal':count+' sucursales')}
      onClick={()=>selectLocations(count)}>{count}</button>)}
    </div>
    {applePicker ? <small>{en?'For 2–4 locations, select an Advanced monthly package.':'Para 2 a 4 sucursales, elige un paquete Advanced mensual.'}</small> :
    <small>{en?'Basic, Intermediate and Advanced offer monthly and annual plans for one location. Advanced offers monthly plans for two to four locations.':'Basic, Intermediate y Advanced ofrecen planes mensuales y anuales para una sucursal. Advanced ofrece planes mensuales para dos a cuatro sucursales.'}</small>}
   </fieldset> : <label>{en?'Locations in the package':'Sucursales del paquete'}
    <input type="number" min={1} max={maxLocations} disabled={busy} value={branches} onChange={e=>selectLocations(Number(e.target.value))}/>
    <small>{en?'The store displays the available package and its final recurring price.':'La tienda muestra el paquete disponible y su precio recurrente final.'}</small>
   </label>}
   {catalogLoading&&<p role="status">{en?'Loading store plans…':'Consultando planes en la tienda…'}</p>}
   {!catalogLoading&&!products.length&&<div>{catalogError?<p role="alert" className={styles.error}>{applePicker?(en?'App Store prices are temporarily unavailable.':'Por el momento no se pudieron cargar los precios del App Store.'):storeErrorMessage(catalogError.cause,en,'STORE_CATALOG_UNAVAILABLE')}</p>:<p>{en?'The store currently has no plans for this number of locations. Select another package or reload.':'La tienda no ofrece planes para esta cantidad de sucursales en este momento. Selecciona otro paquete o vuelve a cargar.'}</p>}<button type="button" className="secondary" disabled={busy||catalogLoading} onClick={()=>setCatalogAttempt(n=>n+1)}>{en?'Reload plans':'Volver a cargar planes'}</button></div>}
   {missingAppleProducts&&!catalogLoading&&<div>
    <p role="status">{en?'The App Store returned only some of the plans for this package.':'El App Store solo devolvió algunos planes para este paquete.'}</p>
    <button type="button" className="secondary" disabled={busy} onClick={()=>setCatalogAttempt(n=>n+1)}>{en?'Reload plans':'Volver a cargar planes'}</button>
   </div>}
   {products.length>0&&<>
    <div className={styles.cycles}>{cycles.map(c=><button key={c} type="button" aria-pressed={visibleCycle===c} onClick={()=>setCycle(c)}>{c==='month'?(en?'Monthly':'Mensual'):(en?'Annual':'Anual')}</button>)}</div>
    <div className={styles.plans}>{products.filter(p=>p.cycle===visibleCycle).map(p=>{
     const benefits=<ul>{(en?planFor(p.plan).en:planFor(p.plan).es).map(line=><li key={line}>{line}</li>)}</ul>;
     return <article key={p.productId+p.cycle}>
      <h3>{p.branches>1?`Advanced · ${p.branches} ${en?"locations":"sucursales"}`:p.name}</h3>
      <p><strong>{p.price}</strong> / {visibleCycle==='month'?(en?'month':'mes'):(en?'year':'año')}</p>
      {applePicker?<details><summary>{en?'Plan features':'Qué incluye'}</summary>{benefits}</details>:benefits}
      {canBuy&&<button className="primary" disabled={busy||!!receipt||!!readConflict||!!expiredPreview||checkingApple||catalogLoading||isCurrent(p)} onClick={()=>void run(changeWithApple?()=>manage(false,p.productId):()=>buy(p),p.productId+p.cycle)}>{workingProduct===p.productId+p.cycle?(en?'Processing…':'Procesando…'):isCurrent(p)?(en?'Current plan':'Plan actual'):storeActionLabel}</button>}
     </article>;
    })}</div>
    <p className={styles.terms}>{en?'Recurring subscription. The store confirms the final price and renewal terms before purchase. It renews automatically until cancelled through your store. Your UnoMesa trial does not restart.':'Suscripción recurrente. La tienda confirma el precio final y las condiciones antes de la compra. Se renueva automáticamente hasta cancelarla en la tienda. La prueba de UnoMesa no se reinicia.'}</p></>}
  </div>}
  {account.is_owner&&!account.trial_exempt&&(canRestore||showOwnershipHelp||(recoverAppleCheckout&&!unresolvedApple))&&
   <details className={styles.purchaseHelp}>
    <summary>{en?'Help with a purchase':'Ayuda con una compra'}</summary>
  {showOwnershipHelp&&<p>{en?'To recover an existing plan, open the restaurant where you bought it and use the Apple Account that made the purchase.':'Para recuperar un plan, abre el restaurante donde lo contrataste y usa la cuenta de Apple con la que lo compraste.'}</p>}
  {showTestFlightHelp&&<div>
   <strong>{en?'Check the Apple account used by TestFlight':'Comprobar qué cuenta usa TestFlight'}</strong>
   <p>{en?'To test a first purchase for a different restaurant, use a separate Sandbox Apple Account with no previous UnoMesa purchases. On the iPhone, sign out of Media & Purchases, then sign in to that sandbox account in Settings → Developer → Sandbox Apple Account. Open the restaurant you want to test and select a plan.':'Para probar la primera compra de otro restaurante, usa una cuenta Sandbox de Apple sin compras previas de UnoMesa. En el iPhone, cierra sesión en Contenido y compras. Luego inicia sesión con esa cuenta en Ajustes → Desarrollador → Cuenta Sandbox de Apple. Abre el restaurante que quieres probar y elige un plan.'}</p>
   <a href="https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight/" target="_blank" rel="noopener noreferrer">{en?'Apple’s TestFlight purchase guide':'Guía de Apple para compras en TestFlight'}</a>
  </div>}

    {canRestore&&<button type="button" className="secondary" disabled={busy} onClick={()=>void run(restore)}>{en?'Restore purchases':'Restaurar compras'}</button>}
   {recoverAppleCheckout&&!unresolvedApple&&!discard&&<button type="button" className="secondary" disabled={busy} onClick={()=>void run(checkHistory)}>{en?'Check my Apple purchase history manually':'Revisar mi historial de compras de Apple manualmente'}</button>}
   {recoverAppleCheckout&&!unresolvedApple&&discard&&<div>
    {discard.evidence==='owner_checked_history'&&<>
     <p>{en?'Open Subscriptions in your Apple Account settings and Purchase History in the App Store. Check the Apple accounts used on your devices for an UnoMesa subscription, a pending charge or an Ask to Buy request.':'Abre Suscripciones en la configuración de tu cuenta de Apple e Historial de compras en el App Store. Revisa las cuentas de Apple que usaste en tus dispositivos y comprueba si hay una suscripción de UnoMesa, un cobro pendiente o una solicitud de compra.'}</p>
     <label><input type="checkbox" checked={historyChecked} onChange={event=>setHistoryChecked(event.target.checked)}/>{en?'I checked my Apple subscriptions, purchase history and pending approvals.':'Revisé mis suscripciones de Apple, mi historial de compras y mis solicitudes pendientes de aprobación.'}</label>
    </>}
    <label><input type="checkbox" checked={noPayment} onChange={event=>setNoPayment(event.target.checked)}/>{en?'I confirm that I did not approve a purchase and have no pending payment on any device for this checkout.':'Confirmo que no aprobé una compra ni tengo un pago pendiente en ningún dispositivo para este intento.'}</label>
    <button type="button" className="secondary" disabled={busy||!noPayment||(discard.evidence==='owner_checked_history'&&!historyChecked)} onClick={()=>void run(discardCheckout)}>{en?'Discard unpaid checkout':'Descartar intento sin cobrar'}</button>
   </div>}
   </details>}
  <p className={styles.terms}><a href={legalHref('terms',language)}>{en?'Terms of use':'Términos de uso'}</a> · <a href={legalHref('privacy',language)}>{en?'Privacy policy':'Política de privacidad'}</a></p>
 </section>;
}
