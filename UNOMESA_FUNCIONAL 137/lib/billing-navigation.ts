// Navigation hints only: only server-verified provider payments can activate paid access.
export const BILLING_RETURN_EVENT = 'unomesa:billing-return';
export const BILLING_RETURN_CHANNEL = 'unomesa-billing-return';
function mobileClient() {
 const host=window as Window & { __unomesaNativeBilling?: number; __unomesaStoreBilling?: string };
 return !!host.__unomesaStoreBilling || host.__unomesaNativeBilling===1 || /UnoMesa-(iOS|Android)\//.test(navigator.userAgent);
}
export function paymentURL(value: unknown) {
 const url = new URL(String(value));
 const allowed = (url.hostname==="checkout.stripe.com" && url.pathname.startsWith("/c/pay/")) ||
  (url.hostname==="billing.stripe.com" && url.pathname.startsWith("/p/session/")) ||
  ['pay.unomesa.com','pay.mrmaa.com'].includes(url.hostname) || /^(?:[a-z0-9-]+\.)?lemonsqueezy\.com$/.test(url.hostname);
 if(url.protocol !== 'https:' || url.username || url.password || url.port || !allowed) throw new Error('No se pudo abrir el pago. Intente nuevamente.');
 return url.href;
}
export function reserveBillingWindow(en: boolean): Window | null {
 if(mobileClient()) return null;
 const tab = window.open('about:blank','_blank');
 if(tab) {
  tab.opener = null;
  tab.document.title = 'UnoMesa';
  const p = tab.document.createElement('p');
  p.textContent = en ? 'Opening secure billing… You can close this tab to return to UnoMesa.' : 'Abriendo pagos seguros… Puede cerrar esta pestaña para volver a UnoMesa.';
  p.style.cssText='font:18px system-ui;padding:32px;line-height:1.5';
  tab.document.body.append(p);
 }
 return tab;
}
export async function openBilling(value: unknown, tab: Window | null): Promise<'native'|'tab'|'blocked'|'legacy'> {
 if(mobileClient()) throw new Error('El pago web no está disponible en la aplicación.');
 const url = paymentURL(value);
 if(!tab || tab.closed) return 'blocked';
 tab.location.replace(url);
 return 'tab';
}
