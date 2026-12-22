import type { PlanCode, BillingInterval } from './plans';
import { deviceSandboxEvidence, nativeStore, storeRequest, supportsAppleDeviceProof } from './store-native';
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
  cancel_at_period_end?: boolean;
  can_checkout: boolean;
  scheduledProductId?: string;
  sandboxAccessUntil?: string;
  sandboxAccessPending?: boolean;
  sandboxAccessReason?: 'device_update' | 'access_setup';
  sandboxAccessDiagnostic?: `UM-AP-SESSION-${'SETUP'|'RECEIPT'|'DEVICE'|'LOGIN'|'GRANT'|'ELIGIBILITY'}`;
  finishSubmittedTransaction?: boolean;
};

type StoreSession = { restaurantId: string; accessToken: string; signal?: AbortSignal; syncDevice?: boolean };
type CacheEntry = StoreSession & {
  pending: boolean;
  expires: number;
  result: Promise<VerifiedAppleState | null>;
  confirm?: (state: VerifiedAppleState | null) => void;
};
let last: CacheEntry | undefined;

export function supportsAppleStoreState() {
  return nativeStore() === 'apple' && (window as any).__unomesaAppleCurrentPurchase === 1;
}

export function supportsApplePurchasePreflight() {
  return supportsAppleStoreState() && (window as any).__unomesaApplePurchasePreflight === 1;
}

export function invalidateAppleStoreState() {
  // A StoreKit notification may arrive while the server is still verifying.
  // Queue the next read behind that request so both never hold the same lease.
  if (last?.pending) last.expires = 0;
  else last = undefined;
}

// Share only a server-verified result with consumers in the exact same login.
export function rememberAppleStoreState(session: StoreSession, state: VerifiedAppleState | null) {
  // A status read may have started before the user confirmed a new purchase.
  // Its consumers must also see the confirmed result for this login.
  if (last?.restaurantId === session.restaurantId && last.accessToken === session.accessToken) last.confirm?.(state);
  last = {...session, pending: false, expires: Date.now() + 15_000, result: Promise.resolve(state)};
}

if (typeof window !== 'undefined') {
  const foreground = () => { if (typeof document !== 'undefined' && document.visibilityState === 'visible') invalidateAppleStoreState(); };
  window.addEventListener('focus', foreground);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', foreground);
  let notifyTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('unomesa:store-updated', () => {
    invalidateAppleStoreState();
    // StoreKit can redeliver several unfinished transactions when the app resumes.
    if (notifyTimer !== undefined) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = undefined;
      window.dispatchEvent(new Event('unomesa:apple-state-changed'));
      window.dispatchEvent(new Event('mrmaa:billing-updated'));
    }, 150);
  });
}

export function verifiedAppleState(data: any, reference: string): VerifiedAppleState | null {
  if (data?.verified !== true || data.provider !== 'apple' || !['test', 'live'].includes(data.mode)
      || !['basic', 'intermediate', 'advanced'].includes(data.plan) || !['month', 'year'].includes(data.cycle)
      || !['active', 'cancelled'].includes(data.status) || !Number.isFinite(Date.parse(data.ends_at))
      || !Number.isInteger(data.branches) || data.branches < 1 || data.branches > 95
      || typeof data.productId !== 'string' || typeof reference !== 'string' || !/^\d{1,40}$/.test(reference)) return null;
  // Keep an unfinished receipt available while the device is still proving the
  // replacement period. Only settle it after this session can use the plan.
  if (data.mode === 'test' && data.status === 'active' && data.sandboxAccessPending === true) {
    return { ...data, reference, finishSubmittedTransaction: false };
  }
  return { ...data, reference };
}

// StoreKit can return the old receipt while the server already sees its replacement.
// Ask this device for the newly reported transaction, never for another purchase.
export async function withCurrentAppleDeviceProof(result: any, reference: string, readStatus: (id: string, deviceProof: string) => Promise<any>) {
  const currentId = result?.sandboxCurrentTransactionId ?? (needsDeviceEvidence(result) ? reference : undefined);
  if (result?.verified !== true || result.provider !== 'apple' || result.mode !== 'test' || result.status !== 'active' ||
      result.sandboxAccessPending !== true || !(Date.parse(result.ends_at) > Date.now()) ||
      typeof result.originalTransactionId !== 'string' || !/^\d{1,40}$/.test(result.originalTransactionId) ||
      typeof currentId !== 'string' || !/^\d{1,40}$/.test(currentId)) return result;
  const {deviceProof} = await deviceSandboxEvidence(currentId, result.productId);
  if (!deviceProof) return result;
  let current;
  try { current = await readStatus(currentId, deviceProof); }
  catch { return result; } // A delayed replacement receipt remains eligible for another check.
  if (current?.verified !== true || current.provider !== 'apple' || current.mode !== 'test' || current.status !== 'active' ||
      current.originalTransactionId !== result.originalTransactionId || current.productId !== result.productId ||
      current.ends_at !== result.ends_at || current.sandboxAccessPending || !(Date.parse(current.sandboxAccessUntil) > Date.now())) return result;
  return {...result, sandboxAccessPending: false, sandboxAccessReason: undefined, sandboxAccessDiagnostic: undefined, sandboxCurrentTransactionId: undefined,
    sandboxAccessUntil: current.sandboxAccessUntil, finishSubmittedTransaction: currentId === reference ? current.finishSubmittedTransaction : false,
    cancel_at_period_end: current.cancel_at_period_end, scheduledProductId: current.scheduledProductId};
}

function needsDeviceEvidence(state: any): boolean {
  return !!(state?.verified === true && state.provider === 'apple' && state.mode === 'test' &&
    state.status === 'active' && state.sandboxAccessPending === true && Date.parse(state.ends_at) > Date.now() &&
    (state.sandboxAccessDiagnostic === 'UM-AP-SESSION-DEVICE' || state.sandboxAccessDiagnostic === 'UM-AP-SESSION-RECEIPT' ||
      (!state.sandboxAccessDiagnostic && state.sandboxAccessReason !== 'access_setup')));
}

async function readStoreEvidence({restaurantId, accessToken, syncDevice, signal}: StoreSession): Promise<VerifiedAppleState | null> {
  async function request(action: string, reference?: string, suppliedProof?: string) {
    const evidence = suppliedProof ? {deviceProof: suppliedProof} : reference ? await deviceSandboxEvidence(reference) : {};
    if (syncDevice) signal?.throwIfAborted();
    const response = await fetch('/api/billing/store', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'apple', restaurant_id: restaurantId, action, reference, ...evidence }),
      signal: AbortSignal.timeout(action === 'status' ? 30_000 : 8000),
    });
    const result = await response.json();
    if (!response.ok) throw new StoreBillingError(result.code || '', result.error, response.status);
    return result;
  }
  const { accountToken } = await request('identity');
  if (!accountToken) return null;
  async function readCurrent() {
    const entry = last;
    let local = await storeRequest('current', { accountToken });
    let reference = local.reference;
    if (typeof reference !== 'string' || !/^\d{1,40}$/.test(reference)) return null;
    let status;
    try {
      status = await request('status', reference);
    } catch (error) {
      // StoreKit may replace a historical reference while Apple is being queried.
      // Check once for a different reference. Never substitute an unfinished
      // receipt, open a purchase sheet, or treat a failed lookup as an expiry.
      const stillReading = () => last === entry && entry?.pending && entry.expires !== 0;
      if (!(error instanceof StoreBillingError) || error.code !== 'STORE_APPLE_LOOKUP' ||
          error.status !== 503 || local.unfinished !== false || entry?.restaurantId !== restaurantId ||
          entry.accessToken !== accessToken || !stillReading()) throw error;
      signal?.throwIfAborted();
      const updated = await storeRequest('current', { accountToken }).catch(() => null);
      signal?.throwIfAborted();
      if (!stillReading() || typeof updated?.reference !== 'string' ||
          !/^\d{1,40}$/.test(updated.reference) || updated.reference === reference) throw error;
      local = updated;
      reference = updated.reference;
      status = await request('status', reference);
    }
    const result = await withCurrentAppleDeviceProof(status, reference, (id, deviceProof) => request('status', id, deviceProof));
    if (syncDevice) signal?.throwIfAborted();
    const state = verifiedAppleState(result, reference);
    if (state && state.finishSubmittedTransaction !== false && local.unfinished === true) {
      // The server has committed the entitlement. StoreKit redelivers unfinished
      // transactions, so a lost acknowledgement must not hide the verified plan.
      void storeRequest('finish', { reference }).catch(() => {});
    }
    return state;
  }
  const state = await readCurrent();
  if (!syncDevice || !supportsAppleDeviceProof() || !needsDeviceEvidence(state)) return state;
  // A user-initiated retry can refresh StoreKit's cache after changing plans in
  // Apple Settings. The references returned by restore never grant access.
  signal?.throwIfAborted();
  try { await storeRequest('restore', {accountToken}); }
  catch { return state; } // Dismissing the Apple sheet does not cancel the verified subscription.
  signal?.throwIfAborted();
  return readCurrent();
}

export async function readAppleStoreState(session: StoreSession): Promise<VerifiedAppleState | null> {
  if (!supportsAppleStoreState()) return null;
  session.signal?.throwIfAborted();
  const sameLogin = last?.restaurantId === session.restaurantId && last.accessToken === session.accessToken;
  if (sameLogin && last?.pending && !last.syncDevice && (last.expires === 0 || session.syncDevice)) {
    await last.result.catch(() => {});
    session.signal?.throwIfAborted();
  }
  if (!last || last.restaurantId !== session.restaurantId || last.accessToken !== session.accessToken ||
      (!last.pending && (session.syncDevice || last.expires <= Date.now()))) {
    let confirm: CacheEntry['confirm'];
    const result = new Promise<VerifiedAppleState | null>((resolve, reject) => {
      confirm = resolve;
      readStoreEvidence(session).then(resolve, reject);
    });
    last = { restaurantId: session.restaurantId, accessToken: session.accessToken, syncDevice: session.syncDevice, result, confirm, pending: true, expires: Infinity };
    // Share an in-flight check until it settles. Briefly reuse an error for focus
    // and visibility events; the explicit Retry button invalidates it immediately.
    function settled(ttl: number) {
      if (last?.result !== result) return;
      last.pending = false;
      last.confirm = undefined;
      if (last.expires !== 0) last.expires = Date.now() + ttl;
    }
    result.then(() => settled(15_000), () => settled(5_000));
  }
  const state = await last.result;
  session.signal?.throwIfAborted();
  return state;
}
