'use client';
import {useState,useEffect,useCallback,useRef} from 'react';
import {supabase} from '@/lib/supabase';
import {useAppPreferences} from './app-preferences';
import {planFor} from '@/lib/plans';
import {nativeStore,nativeShell,storeRequest} from '@/lib/store-native';
import {STORE_CATALOG} from '@/lib/store-catalog';
import {billingPresentation} from '@/lib/billing-presentation';
import {subscriptionManagement} from '@/lib/subscription-management';
import {legalHref} from '@/lib/legal-routes';
import {StoreBillingError, storeErrorCode, storeErrorMessage} from '@/lib/store-billing-message';
import styles from './store-billing.module.css';
type BillingNotice = keyof typeof billingNotices;
const billingNotices = {
  scheduled: ['El cambio de plan está programado para la renovación. Tu plan actual sigue activo hasta entonces.', 'Your plan change is scheduled for renewal. Your current plan remains active until then.'],
  active: ['Compra verificada. Arriba puedes ver tu plan vigente.', 'Purchase verified. Your current plan is shown above.'],
  inactive: ['Compra restaurada. La suscripción está inactiva.', 'Purchase restored. The subscription is inactive.'],
  pending: ['Pendiente de aprobación o pago en la tienda. No vuelvas a pagar.', 'Awaiting approval or payment in the store. Do not pay again.'],
  cancelled: ['Compra cancelada.', 'Purchase cancelled.'],
  refreshed: ['Estado verificado con tu proveedor de pago.', 'Status verified with your payment provider.'],
  expired: ['Tu suscripción anterior venció. Puedes suscribirte de nuevo en la misma tienda.', 'Your previous subscription expired. You may subscribe again in the same store.'],
  unlinked: ['Todavía no hay una suscripción de pago vinculada.', 'No paid subscription is linked yet.'],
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
 return state.reason==='archived_expired' ? 'expired' : 'unlinked';
}

type BillingRouterProps={restaurantId:string;Lemon:React.ComponentType<{restaurantId:string}>};
export function BillingRouter(props:BillingRouterProps) {
 return <BillingAccount key={props.restaurantId} {...props}/>;
}
function BillingAccount({restaurantId,Lemon}:BillingRouterProps) {
 const {language}=useAppPreferences(),en=language==='en';
 const [result,setResult]=useState<{id:string;data:any}|null>(null);
 const request=useRef(0);
 const load=useCallback(async()=>{
  const version=++request.current;
  const publish=(data:any)=>{if(version===request.current)setResult({id:restaurantId,data});};
  try {
   const selected=await supabase.rpc('v2_account_billing',{p_restaurant:restaurantId});
   if(selected.error||!selected.data)throw new Error();
   const root=selected.data.billing_root_id||restaurantId;
   if(!selected.data.is_owner){publish({account:selected.data,provider:null,mode:null,rootId:root,canCheckout:false});return;}
   const [account,source]=await Promise.all([supabase.rpc('v2_account_billing',{p_restaurant:root}),supabase.rpc('v2_billing_source',{p_restaurant:root})]);
   if(account.error||source.error||!account.data)throw new Error();
   publish({account:account.data,rootId:root,provider:source.data?.provider,mode:source.data?.mode,canCheckout:source.data?.can_checkout});
  } catch {publish(null);}
 },[restaurantId]);
 useEffect(()=>{void load();return()=>{request.current++;};},[load]);
 if(!result||result.id!==restaurantId)return <p role="status">{en?'Loading subscription…':'Cargando suscripción…'}</p>;
 const data=result.data;
 if(!data)return <section role="alert"><p>{en?'Could not load your subscription. Check your connection and try again.':'No se pudo cargar la suscripción. Revisa tu conexión y vuelve a intentarlo.'}</p><button onClick={()=>void load()}>{en?'Retry':'Reintentar'}</button></section>;
 if(data.account.is_owner&&!nativeShell()&&(!data.provider||data.provider==='lemon_squeezy'))return <><p className={styles.source}>{en?'Payment provider: UnoMesa website · Lemon Squeezy':'Proveedor de pago: web de UnoMesa · Lemon Squeezy'}</p><Lemon restaurantId={data.rootId||restaurantId}/></>;
 return <StoreBillingPanel key={restaurantId} restaurantId={data.rootId||restaurantId} {...data} reload={load}/>;
}
function StoreBillingPanel({restaurantId,account,provider,mode,canCheckout,reload}:{restaurantId:string;account:any;provider:string|null;mode:string|null;canCheckout:boolean;reload:()=>Promise<void>}) {
 const {language}=useAppPreferences(),en=language==='en',native=nativeStore(),shell=nativeShell();
 const alternateAppleEnvironment=native==='apple' && typeof window!=='undefined' && (window as any).__unomesaStoreChangesAllowed===false;
 const returnPending=useRef(false);
 const mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const source=provider==='apple'?'Apple App Store':provider==='google_play'?'Google Play':provider==='lemon_squeezy'?(en?'UnoMesa website':'web de UnoMesa'):null;
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState<BillingNotice|null>(null),[error,setError]=useState<{cause:unknown}|null>(null),[products,setProducts]=useState<any[]>([]),[cycle,setCycle]=useState('month'),[branches,setBranches]=useState(Math.min(95,Math.max(1,account.branch_capacity||1)));
 const [catalogLoading,setCatalogLoading]=useState(false),[catalogError,setCatalogError]=useState<{cause:unknown}|null>(null),[catalogAttempt,setCatalogAttempt]=useState(0);
 const view=billingPresentation(account),canBuy=!alternateAppleEnvironment&&account.is_owner&&!account.trial_exempt&&native&&(!provider||native===provider);
 const api=useCallback(async(action:string,extra:any={})=>{
  const session=await supabase.auth.getSession();const token=session.data.session?.access_token;if(!token)throw new StoreBillingError('STORE_SIGN_IN');
  const response=await fetch(action==='refresh'?'/api/billing/refresh':'/api/billing/store',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({restaurant_id:restaurantId,provider:native,action,language,...extra})});
  const result=await response.json();if(!response.ok)throw new StoreBillingError(result.code||'',result.error,response.status);return result;
 },[restaurantId,native,language]);
 useEffect(()=>{
  let alive=true;
  setProducts([]);setCatalogError(null);setCatalogLoading(!!native);
  if(native)void (async()=>{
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
 },[native,branches,en,catalogAttempt]);
 useEffect(()=>{
  let alive=true;
  const returned=(event:Event)=>{
   if(document.visibilityState==='hidden'||!returnPending.current)return;
   if(event.type==='unomesa:billing-return')event.preventDefault();
   returnPending.current=false;
   void (async()=>{
    try {
     const state=await api('refresh');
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
 },[api,reload]);
 const operation=useRef(false);
 const run=async(task:()=>Promise<void>)=>{
  if(operation.current)return;
  operation.current=true;
  setBusy(true);setError(null);setNotice(null);
  try{
   await task();
   if(!mounted.current)return;
   await reload();
   window.dispatchEvent(new Event('mrmaa:billing-updated'));
  }catch(e){if(mounted.current)setError({cause:e});}
  finally{operation.current=false;if(mounted.current)setBusy(false);}
 };
 async function verify(items:any[], requestedProduct?:string) {
  let verified=false,active=false,scheduled=false,pending=false,cancelled=false;
  for(const item of items){
   if(!mounted.current)return;
   let result;
   try {result=await api('verify',{reference:item.reference});}
   catch(e){
    // Restore can return purchases from a different UnoMesa account on the same device.
    const code=storeErrorCode(e);
    if(!requestedProduct && code==='STORE_ACCOUNT_MISMATCH')continue;
    if(code==='STORE_PENDING'){pending=true;continue;}
    if(code==='STORE_PURCHASE_CANCELLED'){cancelled=true;continue;}
    throw e;
   }
   if(!result.verified)continue;
   await storeRequest('finish',{reference:item.reference});
   verified=true;
   active ||= result.status==='active';
   scheduled ||= !!scheduledPlan(result) && (!requestedProduct || result.scheduledProductId===requestedProduct);
  }
  if(!verified){
   if(pending){setNotice('pending');return;}
   if(cancelled){setNotice('cancelled');return;}
   throw new StoreBillingError('STORE_NO_PURCHASES');
  }
  setNotice(scheduled?'scheduled':active?'active':'inactive');
 }
 async function manage(){
  // Play returns as soon as its external activity opens; iOS resolves when its management sheet closes.
  returnPending.current=native==='google_play';
  try {
   await storeRequest('manage');
   if(native!=='google_play'&&mounted.current){
    const state=await api('refresh');
    if(mounted.current)setNotice(refreshNotice(state));
   }
  }catch(e){returnPending.current=false;throw e;}
 }
 async function buy(item:any) {
  if(alternateAppleEnvironment)return;
  const prepared=await api('prepare',{plan:item.plan,cycle:item.cycle,branches:item.branches||branches});
  if(!mounted.current)return;
  if(prepared.replacementMode==='without_proration'&&!window.confirm(en?`Your capacity will change to ${item.branches} locations when you confirm the purchase. Google Play will charge the lower price at your next renewal. Continue?`:`Su capacidad cambiará a ${item.branches} locales al confirmar la compra. Google Play cobrará la tarifa menor en la siguiente renovación. ¿Continuar?`))return;
  const result=await storeRequest('purchase',prepared);if(result.pending){setNotice('pending');return;}if(result.cancelled){setNotice('cancelled');return;}await verify(result.purchases||[],item.productId);
 }
 const sameStore=!!native&&native===provider;
 // SQL 55 reserves the store before the sheet opens. Only a verified store purchase records a paid period.
 const checkoutOnly = (provider==='apple' || provider==='google_play') && canCheckout===true && !view.paid;
 const paidActive = view.paid && !view.ended && account.can_write && account.subscription_status!=='cancelled';
 const trialActive = !view.paid && account.can_write && !view.trialEnded;
 const management = checkoutOnly ? null : subscriptionManagement(provider,native,shell);
 const statusLabel = account.trial_exempt ? (en?'Complimentary access':'Acceso sin pagos')
  : paidActive ? (en?'Active':'Activa') : trialActive ? (en?'Free trial':'Prueba gratuita') : (en?'Inactive':'Inactiva');
 const cycles=['month','year'].filter(c=>products.some(p=>p.cycle===c));
 const visibleCycle=cycles.includes(cycle)?cycle:cycles[0];
 const isCurrent=(item:any)=>sameStore && !canCheckout && paidActive &&
  item.plan===account.plan_code && item.cycle===account.billing_cycle && item.branches===(account.branch_capacity||1);

 return <section className={styles.panel} aria-busy={busy}>
  <div><p className={styles.eyebrow}>{en?'ONE ACCOUNT · ALL YOUR DEVICES':'UNA CUENTA · TODOS SUS DISPOSITIVOS'}</p><h2>{en?'Your subscription':'Su suscripción'}</h2><p>{en?'Use the same UnoMesa account on web, iPhone, iPad and Android.':'Use la misma cuenta de UnoMesa en web, iPhone, iPad y Android.'}</p></div>
  <div className={styles.summary}>
   <strong>{planFor(account.plan_code).name}{account.branch_capacity>1?` · ${account.branch_capacity} ${en?"locations":"sucursales"}`:""}</strong>
   <span>{statusLabel}</span>
   {source&&!checkoutOnly&&<p>{en?'Purchased through: ':'Contratada en: '}<b>{source}</b>{mode==='test'?' · TEST':''}</p>}
   {view.end&&<p>{view.ended?(en?'Period ended: ':'El período terminó el '):(en?'Period ends: ':'Fin del período: ')}{new Date(view.end).toLocaleDateString(en?'en-US':'es-GT')}</p>}
   {paidActive&&account.billing_cancel_at_period_end&&<p>{en?'Automatic renewal is off. Access continues until the paid period ends.':'Renovación automática desactivada. El acceso continúa hasta terminar el período pagado.'}</p>}
  </div>
  {error&&<p role="alert" className={styles.error}>{storeErrorMessage(error.cause,en)}</p>}{notice&&<p role="status" className={styles.notice}>{billingNotices[notice][en?1:0]}</p>}
  {!account.is_owner?<p>{en?'Only the restaurant owner can manage billing.':'Solo el propietario del restaurante puede gestionar los pagos.'}</p>:account.trial_exempt?<p>{en?'This account does not require a paid subscription.':'Esta cuenta no requiere una suscripción de pago.'}</p>:<>
   {alternateAppleEnvironment&&<p role="status">{en?'Purchases are unavailable in this environment. Open the matching environment from the sign-in screen, or reopen UnoMesa to check again.':'Las compras no están disponibles en este entorno. Abre el entorno correspondiente desde el inicio de sesión o vuelve a abrir UnoMesa para comprobarlo.'}</p>}
   {checkoutOnly&&!sameStore&&<p>{en?`No paid subscription has been verified. Open UnoMesa on the device where you started checkout with ${source} to retry or restore a purchase.`:`Todavía no se ha verificado una suscripción de pago. Abre UnoMesa en el dispositivo donde iniciaste la compra con ${source} para reintentar o restaurarla.`}</p>}
   {source&&!checkoutOnly&&<p>{provider==='lemon_squeezy'?(en?'Your existing subscription is managed by the original payment provider. Changes apply to every device.':'Tu suscripción se gestiona con el proveedor de pago original. Los cambios se reflejan en todos tus dispositivos.'):(en?`Manage payments, renewal and cancellation through ${source}, where you subscribed.`:`Gestione los pagos, la renovación y la cancelación en ${source}, donde contrató el plan.`)}</p>}
   <div className={styles.actions}>
    {!alternateAppleEnvironment&&management?.kind==='native'&&<button type="button" className="primary" disabled={busy} onClick={()=>void run(manage)}>{en?'Manage subscription':'Gestionar suscripción'}</button>}
    {!alternateAppleEnvironment&&management?.kind==='link'&&<a className="secondary" target="_blank" rel="noopener noreferrer" href={management.href} onClick={()=>{returnPending.current=true;}}>{provider==='lemon_squeezy'?(en?'Manage on the website':'Gestionar en la web'):provider==='apple'?(en?'Manage with Apple':'Gestionar con Apple'):(en?'Manage with Google Play':'Gestionar con Google Play')}</a>}
    {!alternateAppleEnvironment&&native&&(!provider||sameStore)&&<button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const r=await storeRequest('restore');if(r.pending){setNotice('pending');return;}await verify(r.purchases||[]);})}>{en?'Restore purchases':'Restaurar compras'}</button>}
    {provider&&!checkoutOnly&&<button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const r=await api('refresh');if(mounted.current)setNotice(refreshNotice(r));})}>{en?'Refresh status':'Actualizar estado'}</button>}
   </div>
   {shell&&!native&&<p>{en?'Update UnoMesa to purchase or restore subscriptions in this store.':'Actualice UnoMesa para comprar o restaurar suscripciones en esta tienda.'}</p>}
  </>}
  {native&&<div className={styles.panel} aria-busy={catalogLoading}>
   <h3>{en?'Available plans':'Planes disponibles'}</h3>
   <label>{en?'Locations in the package':'Sucursales del paquete'}<input type="number" min={1} max={95} disabled={busy} value={branches} onChange={e=>{const n=Number(e.target.value);if(Number.isSafeInteger(n)&&n>=1&&n<=95&&n!==branches){setProducts([]);setBranches(n);if(n>1)setCycle('month');}}}/><small>{en?'The store displays the available package and its final recurring price.':'La tienda muestra el paquete disponible y su precio recurrente final.'}</small></label>
   {catalogLoading&&<p role="status">{en?'Loading store plans…':'Consultando planes en la tienda…'}</p>}
   {!catalogLoading&&!products.length&&<div>{catalogError?<p role="alert" className={styles.error}>{storeErrorMessage(catalogError.cause,en,'STORE_CATALOG_UNAVAILABLE')}</p>:<p>{en?'The store currently has no plans for this number of locations. Select another package or reload.':'La tienda no ofrece planes para esta cantidad de sucursales en este momento. Selecciona otro paquete o vuelve a cargar.'}</p>}<button type="button" className="secondary" disabled={busy||catalogLoading} onClick={()=>setCatalogAttempt(n=>n+1)}>{en?'Reload plans':'Volver a cargar planes'}</button></div>}
   {products.length>0&&<><div className={styles.cycles}>{cycles.map(c=><button key={c} type="button" aria-pressed={visibleCycle===c} onClick={()=>setCycle(c)}>{c==='month'?(en?'Monthly':'Mensual'):(en?'Annual':'Anual')}</button>)}</div><div className={styles.plans}>{products.filter(p=>p.cycle===visibleCycle).map(p=><article key={p.productId+p.cycle}><h3>{p.branches>1?`Advanced · ${p.branches} ${en?"locations":"sucursales"}`:p.name}</h3><p><strong>{p.price}</strong> / {visibleCycle==='month'?(en?'month':'mes'):(en?'year':'año')}</p><ul>{(en?planFor(p.plan).en:planFor(p.plan).es).map(line=><li key={line}>{line}</li>)}</ul>{canBuy&&<button className="primary" disabled={busy||catalogLoading||isCurrent(p)} onClick={()=>void run(()=>buy(p))}>{isCurrent(p)?(en?'Current plan':'Plan actual'):provider&&!canCheckout?(en?'Change package':'Cambiar paquete'):(en?'Subscribe':'Suscribirse')}</button>}</article>)}</div><p className={styles.terms}>{en?'Recurring subscription. The store confirms the final price and renewal terms before purchase. It renews automatically until cancelled through your store. Your UnoMesa trial does not restart.':'Suscripción recurrente. La tienda confirma el precio final y las condiciones antes de la compra. Se renueva automáticamente hasta cancelarla en la tienda. La prueba de UnoMesa no se reinicia.'}</p></>}
  </div>}
  <p className={styles.terms}><a href={legalHref('terms',language)}>{en?'Terms of use':'Términos de uso'}</a> · <a href={legalHref('privacy',language)}>{en?'Privacy policy':'Política de privacidad'}</a></p>
 </section>;
}
