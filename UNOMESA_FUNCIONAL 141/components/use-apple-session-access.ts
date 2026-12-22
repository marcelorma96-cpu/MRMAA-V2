'use client';

import {useEffect, useRef, useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import type {VerifiedAccount} from '@/lib/account-access';
import {invalidateAppleStoreState, readAppleStoreState, supportsAppleStoreState} from '@/lib/apple-store-session';
import {boundedRead, ReadTimeoutError} from '@/lib/initial-read';
import {SESSION_VERIFICATION_TIMEOUT, sessionTokenId} from '@/lib/session-verification';
import {supabase} from '@/lib/supabase';
import {storeErrorCode} from '@/lib/store-billing-message';
import {supportsAppleDeviceProof} from '@/lib/store-native';

type DeviceLease = {
  owner: string; login: string; root: string; until: number; periodEnd: number; plan: VerifiedAccount['planCode']; cancelAtPeriodEnd: boolean;
};

export function useAppleSessionAccess(session: Session | null, account: VerifiedAccount | null) {
  const [proof, setProof] = useState<DeviceLease | null>(null);
  const [clock, setClock] = useState(0);
  const [checked, setChecked] = useState<{scope: string; result: 'active' | 'empty' | 'unavailable' | 'conflict'; periodEnd: number} | null>(null);
  const [slowScope, setSlowScope] = useState<string | null>(null);
  const [syncingScope, setSyncingScope] = useState<string | null>(null);
  const snapshot = useRef(account);
  snapshot.current = account;
  const owner = session?.user.id;
  const login = session && sessionTokenId(session.access_token);
  const root = account?.billingRootId || account?.restaurantId;
  const databaseLease = account?.sandboxAccessUntil || '';
  const hasSandbox = Boolean(databaseLease);
  const eligible = !!account && account.isOwner && !account.branchDeletedAt && !account.trialExempt &&
    !['deleted','suspended'].includes(account.accessStatus) &&
    (hasSandbox || !account.canWrite || (!account.paidUntil && account.subscriptionStatus === 'trialing'));

  const scope = eligible && owner && login && root && supportsAppleStoreState() ? JSON.stringify([owner, login, root]) : null;

  useEffect(() => {
    if (!scope) {
      setChecked(null);
      setProof(null);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let revision = 0;
    let again = false;
    let freshQueued = false;
    let syncQueued = false;
    let syncing = false;
    let deviceProofNeededUntil = 0;
    let retries = 0;
    let lastLeaseEnd = 0;
    const offlineNow = () => navigator.onLine === false;
    function record(result: 'active' | 'empty' | 'unavailable' | 'conflict', periodEnd = 0) {
      setChecked(previous => previous?.scope === scope && previous.result === result && previous.periodEnd === periodEnd
        ? previous : {scope: scope!, result, periodEnd});
    }
    function askDatabase() { window.dispatchEvent(new Event('unomesa:application-access-changed')); }
    function schedule(delay: number) {
      clearTimeout(timer);
      timer = setTimeout(() => { if (document.visibilityState === 'visible') void check(true); }, delay);
    }
    function retryPending() {
      const delays = [1500, 4000, 10_000, 25_000];
      if (retries < delays.length) schedule(delays[retries++]);
    }
    async function check(fresh: boolean, syncDevice = false) {
      if (controller.signal.aborted || offlineNow()) return;
      if (syncDevice && syncing) return;
      if (running) { again = true; freshQueued ||= fresh; syncQueued ||= syncDevice; return; }
      running = true;
      syncing = syncDevice;
      if (syncDevice) setSyncingScope(scope);
      const current = revision;
      try {
        // The shell keeps its React session across Supabase token rotations.
        const userSession = (await boundedRead(() => supabase.auth.getSession(), controller.signal, SESSION_VERIFICATION_TIMEOUT)).data.session;
        if (controller.signal.aborted || current !== revision || offlineNow()) return;
        if (!userSession || userSession.user.id !== owner || sessionTokenId(userSession.access_token) !== login) {
          setProof(null); record('unavailable');
          return;
        }
        if (fresh) invalidateAppleStoreState();
        const state = await readAppleStoreState({restaurantId: root!, accessToken: userSession.access_token, signal: controller.signal, syncDevice});
        if (controller.signal.aborted || current !== revision || offlineNow()) return;
        const periodEnd = Date.parse(state?.ends_at || '');
        const until = Math.min(Date.parse(state?.sandboxAccessUntil || ''), periodEnd);
        const activeApple = state?.verified && state.provider === 'apple' && state.status === 'active' && periodEnd > Date.now();
        const diagnostic = state?.sandboxAccessDiagnostic;
        deviceProofNeededUntil = activeApple && state.mode === 'test' && state.sandboxAccessPending === true &&
          (diagnostic === 'UM-AP-SESSION-DEVICE' || diagnostic === 'UM-AP-SESSION-RECEIPT' || (!diagnostic && state.sandboxAccessReason !== 'access_setup'))
          ? periodEnd : 0;
        record(activeApple ? 'active' : 'empty', activeApple ? periodEnd : 0);
        if (activeApple && state.mode === 'test' && (until > Date.now() || state.sandboxAccessPending === true)) {
          const granted = state.sandboxAccessPending !== true && until > Date.now();
          setProof({owner: owner!, login: login!, root: root!, until: granted ? until : 0, periodEnd, plan: state.plan, cancelAtPeriodEnd: state.cancel_at_period_end === true});
          if (!granted) {
            if (supportsAppleDeviceProof()) retryPending();
            return;
          }
          retries = 0;
          lastLeaseEnd = until;
          const storedEnd = Date.parse(snapshot.current?.sandboxAccessUntil || '');
          if (storedEnd !== until || snapshot.current?.planCode !== state.plan) askDatabase();
          // A short sandbox billing period may end before the next regular refresh.
          schedule(Math.min(until - Date.now() + 20, Math.max(15_000, until - Date.now() - 45_000)));
        } else {
          clearTimeout(timer);
          setProof(null);
          const liveNeedsRefresh = activeApple && state.mode === 'live' && (!snapshot.current?.canWrite || !snapshot.current.paidUntil);
          if (lastLeaseEnd || snapshot.current?.sandboxAccessUntil || liveNeedsRefresh) askDatabase();
          lastLeaseEnd = 0;
        }
      } catch (error) {
        if (controller.signal.aborted || current !== revision) return;
        setProof(null);
        const code = storeErrorCode(error);
        record(code === 'STORE_ACCOUNT_MISMATCH' ? 'conflict' : 'unavailable');
        if (code === 'STORE_ACCOUNT_MISMATCH') {
          deviceProofNeededUntil = 0;
          clearTimeout(timer);
          lastLeaseEnd = 0;
          if (snapshot.current?.sandboxAccessUntil) askDatabase();
        } else if (code === 'STORE_APPLE_SYNC_PENDING' || error instanceof ReadTimeoutError) {
          retryPending();
        } else if (snapshot.current?.sandboxAccessUntil || lastLeaseEnd > Date.now()) {
          // Some captive or disconnected networks still report navigator.onLine.
          schedule(15_000);
        }
      } finally {
        running = false;
        syncing = false;
        if (syncDevice && !controller.signal.aborted) setSyncingScope(null);
        if (again && !controller.signal.aborted) {
          const fresh = freshQueued, sync = syncQueued && deviceProofNeededUntil > Date.now();
          again = false; freshQueued = false; syncQueued = false;
          void check(fresh, sync);
        }
      }
    }
    const offline = () => { revision++; clearTimeout(timer); lastLeaseEnd = 0; setProof(null); record('unavailable'); };
    const visible = () => { if (document.visibilityState === 'visible') { retries = 0; void check(false); } };
    const retry = () => { retries = 0; if (document.visibilityState === 'visible') void check(true); };
    const manualRetry = () => {
      retries = 0;
      if (document.visibilityState === 'visible') void check(true, supportsAppleDeviceProof() && deviceProofNeededUntil > Date.now());
    };
    const changed = () => { void check(false); };
    if (offlineNow()) offline(); else void check(false);
    window.addEventListener('offline', offline);
    window.addEventListener('online', retry);
    window.addEventListener('unomesa:apple-verification-retry', manualRetry);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('unomesa:apple-state-changed', changed);
    window.addEventListener('unomesa:subscription-purchased', changed);
    return () => {
      controller.abort(); clearTimeout(timer);
      setSyncingScope(null);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', retry);
      window.removeEventListener('unomesa:apple-verification-retry', manualRetry);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('unomesa:apple-state-changed', changed);
      window.removeEventListener('unomesa:subscription-purchased', changed);
    };
  }, [scope, owner, login, root, hasSandbox]);

  const scoped = proof?.owner === owner && proof?.login === login && proof?.root === root ? proof : null;
  const until = Math.min(Date.parse(databaseLease), scoped?.until ?? 0);
  const check = scope && checked?.scope === scope ? checked : null;
  const boundary = scoped ? (scoped.until === 0 ? scoped.periodEnd : until) : check?.periodEnd ?? 0;
  useEffect(() => {
    if (!Number.isFinite(boundary) || boundary <= Date.now()) return;
    const timer = setTimeout(() => {
      setClock(value => value + 1);
      window.dispatchEvent(new Event('unomesa:application-access-changed'));
    }, Math.min(boundary - Date.now() + 1, 2147483647));
    return () => clearTimeout(timer);
  }, [boundary, clock]);
  const lease = eligible && scoped && scoped.plan === account?.planCode && until > Date.now() &&
    typeof navigator !== 'undefined' && navigator.onLine !== false ? scoped : null;
  const result = check?.result;
  const active = check?.result === 'active' && check.periodEnd > Date.now();
  const restricted = hasSandbox || (!account?.canWrite && (account?.branchEnabled !== false || account?.canReadBranch === false));
  const awaitingAccess = !!scope && restricted && !lease && (!result || active);
  const waitingForPermissions = !!scope && !!active && !lease &&
    (scoped ? scoped.until > Date.now() : !account?.canWrite || !account.paidUntil || hasSandbox);
  useEffect(() => {
    if (!waitingForPermissions) return;
    // The first account read after Apple verifies a change can still return the
    // previous plan. Re-read permissions without aborting a pending read or
    // starting another checkout. Expiration and tenant changes cancel these timers.
    const timers = [1500, 4000, 10_000, 25_000].map(delay => setTimeout(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        window.dispatchEvent(new Event('mrmaa:billing-updated'));
      }
    }, delay));
    return () => timers.forEach(clearTimeout);
  }, [scope, waitingForPermissions, scoped?.plan, check?.periodEnd]);
  // Keep the existing opening screen across the device check and the following
  // permission read. If either stalls, offer verification without mounting checkout.
  useEffect(() => {
    if (!awaitingAccess) { setSlowScope(null); return; }
    const timer = setTimeout(() => setSlowScope(scope), 8000);
    return () => clearTimeout(timer);
  }, [scope, awaitingAccess]);
  return {
    lease,
    opening: awaitingAccess && slowScope !== scope,
    verifyInsteadOfCheckout: !!scope && restricted && !lease && (awaitingAccess || result === 'unavailable'),
    // The entry screen can display products even when a passive status read
    // failed. A verified entitlement still requires the matching database lease.
    appleOwner: !!scope,
    unavailable: !!scope && result === 'unavailable',
    purchaseConflict: !!scope && result === 'conflict',
    confirming: active && !lease,
    syncing: !!scope && syncingScope === scope,
    holdTrialNotice: !!scope && (!result || active),
  };
}
