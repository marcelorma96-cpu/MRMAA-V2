import type { StoreProvider } from './store-catalog';
import { StoreBillingError } from './store-billing-message';

export function nativeStore(): StoreProvider | null {
  if (typeof window === 'undefined') return null;
  const provider = (window as any).__unomesaStoreBilling;
  return provider === 'apple' || provider === 'google_play' ? provider : null;
}

export function nativeShell() {
  return !!nativeStore() || (typeof window !== 'undefined' && (/UnoMesa/i.test(navigator.userAgent) || document.documentElement.dataset.unomesaApp === 'true'));
}

export async function storeRequest(action: string, values: Record<string,unknown> = {}): Promise<any> {
  if (!nativeStore()) throw new StoreBillingError('STORE_DISABLED');
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const end = () => {
      clearTimeout(timer);
      window.removeEventListener('unomesa:store-result', listener);
    };
    const listener = (event: Event) => {
      const data = (event as CustomEvent).detail;
      if (data?.requestId !== requestId) return;
      end();
      if (data.error) reject(new StoreBillingError(data.errorCode || '', data.error));
      else resolve(data);
    };
    const timer = setTimeout(() => { end(); reject(new StoreBillingError('STORE_TIMEOUT')); }, action === 'current' ? 8000 : 180000);
    window.addEventListener('unomesa:store-result', listener);
    try {
      (window as any).webkit.messageHandlers.unomesa.postMessage({...values, type:'storeBilling', action, requestId});
    } catch (error) {
      end();
      reject(error);
    }
  });
}
