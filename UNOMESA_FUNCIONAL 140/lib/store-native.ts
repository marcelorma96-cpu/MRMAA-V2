import type { StoreProvider } from './store-catalog';
import { StoreBillingError } from './store-billing-message';

const readTimeouts: Partial<Record<string, number>> = { current: 8_000, sandboxEvidence: 8_000, catalog: 15_000 };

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
    const timer = setTimeout(() => {
      end();
      reject(new StoreBillingError(action === 'catalog' ? 'STORE_CATALOG_UNAVAILABLE' : 'STORE_TIMEOUT'));
    }, readTimeouts[action] ?? 180_000);
    window.addEventListener('unomesa:store-result', listener);
    try {
      (window as any).webkit.messageHandlers.unomesa.postMessage({...values, type:'storeBilling', action, requestId});
    } catch (error) {
      end();
      reject(error);
    }
  });
}


export function supportsAppleDeviceProof() {
  return nativeStore() === 'apple' && (window as any).__unomesaAppleDeviceProof === 1;
}

// Older builds can still reconcile their purchases. Only a receipt provided by
// this device can open an editing session for a simulated Apple purchase.
export async function deviceSandboxEvidence(reference: unknown, productId?: string): Promise<{deviceProof?: string}> {
  if (!supportsAppleDeviceProof() || typeof reference !== 'string' || !/^\d{1,40}$/.test(reference)) return {};
  try {
    const {deviceProof} = await storeRequest('sandboxEvidence', productId ? {reference, productId} : {reference});
    return typeof deviceProof === 'string' && deviceProof.length <= 24000 ? {deviceProof} : {};
  } catch {
    // Let the store verify payment independently, even if StoreKit is busy.
    return {};
  }
}

// A retry only re-reads an existing transaction. Never reopen the store sheet.
// More time for an owner-confirmed receipt whose ID is not yet visible at Apple.
export function appleReceiptRetryDelay(code: string, ownerReceipt: boolean, retry: number, elapsedMs: number) {
  const delays = code === 'STORE_APPLE_LOOKUP' && ownerReceipt ? [1000, 3000, 7000, 12000, 12000]
    : code === 'STORE_APPLE_SYNC_PENDING' ? [350, 1000] : [];
  const delay = delays[retry];
  return delay !== undefined && elapsedMs >= 0 && elapsedMs + delay <= 45000 ? delay : null;
}
