import type { PlanCode, BillingInterval } from './plans';
import { nativeStore, storeRequest } from './store-native';
import { StoreBillingError } from './store-billing-message';

export type VerifiedAppleState = {
  verified: true;
  provider: 'apple';
  mode: 'test' | 'live';
  reference: string;
  productId: string;
  plan: PlanCode;
  cycle: BillingInterval;
  branches: number;
  status: 'active' | 'cancelled';
  ends_at: string;
  cancel_at_period_end: boolean;
  can_checkout: boolean;
  scheduledProductId?: string;
};

type StoreSession = { restaurantId: string; accessToken: string; signal?: AbortSignal };
type CacheEntry = StoreSession & { expires: number; result: Promise<VerifiedAppleState | null> };
let last: CacheEntry | undefined;

export function supportsAppleStoreState() {
  return nativeStore() === 'apple' && (window as any).__unomesaAppleCurrentPurchase === 1;
}

export function invalidateAppleStoreState() { last = undefined; }

// Share only a server-verified result with consumers in the exact same login.
export function rememberAppleStoreState(session: StoreSession, state: VerifiedAppleState) {
  last = {...session, expires: Date.now() + 15_000, result: Promise.resolve(state)};
}

if (typeof window !== 'undefined') {
  window.addEventListener('unomesa:store-updated', () => {
    invalidateAppleStoreState();
    window.dispatchEvent(new Event('mrmaa:billing-updated'));
  });
}

export function verifiedAppleState(data: any, reference: string): VerifiedAppleState | null {
  if (data?.verified !== true || data.provider !== 'apple' || !['test', 'live'].includes(data.mode)
      || !['basic', 'intermediate', 'advanced'].includes(data.plan) || !['month', 'year'].includes(data.cycle)
      || !['active', 'cancelled'].includes(data.status) || !Number.isFinite(Date.parse(data.ends_at))
      || !Number.isInteger(data.branches) || data.branches < 1 || data.branches > 95
      || typeof data.productId !== 'string' || typeof reference !== 'string' || !/^\d{1,40}$/.test(reference)) return null;
  return { ...data, reference };
}

async function readStoreEvidence({restaurantId, accessToken}: StoreSession): Promise<VerifiedAppleState | null> {
  async function request(action: string, reference?: string) {
    const response = await fetch('/api/billing/store', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'apple', restaurant_id: restaurantId, action, reference }),
      signal: AbortSignal.timeout(8000),
    });
    const result = await response.json();
    if (!response.ok) throw new StoreBillingError(result.code || '', result.error, response.status);
    return result;
  }
  const { accountToken } = await request('identity');
  if (!accountToken) return null;
  // The read-only native action consults StoreKit on this installation. It never
  // syncs the Apple account interactively or reuses a receipt saved by UnoMesa.
  const local = await storeRequest('current', { accountToken });
  const reference = local.reference;
  if (typeof reference !== 'string' || !/^\d{1,40}$/.test(reference)) return null;
  const state = verifiedAppleState(await request('status', reference), reference);
  if (state && local.unfinished === true) {
    // The server has committed the entitlement. StoreKit redelivers unfinished
    // transactions, so a lost acknowledgement must not hide the verified plan.
    void storeRequest('finish', { reference }).catch(() => {});
  }
  return state;
}

export async function readAppleStoreState(session: StoreSession): Promise<VerifiedAppleState | null> {
  if (!supportsAppleStoreState()) return null;
  session.signal?.throwIfAborted();
  if (!last || last.restaurantId !== session.restaurantId || last.accessToken !== session.accessToken || last.expires <= Date.now()) {
    const result = readStoreEvidence(session);
    last = { restaurantId: session.restaurantId, accessToken: session.accessToken, result, expires: Date.now() + 15_000 };
    // A failed refresh can be retried immediately. A response from an older
    // login never replaces the entry of the current user.
    result.catch(() => { if (last?.result === result) last = undefined; });
  }
  const state = await last.result;
  session.signal?.throwIfAborted();
  return state;
}
