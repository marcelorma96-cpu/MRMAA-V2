'use client';

import {useEffect, useRef, useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import type {VerifiedAccount} from '@/lib/account-access';
import {invalidateAppleStoreState, readAppleStoreState, supportsAppleStoreState} from '@/lib/apple-store-session';
import {sessionTokenId} from '@/lib/session-verification';
import {supabase} from '@/lib/supabase';
import {storeErrorCode} from '@/lib/store-billing-message';
import {supportsAppleDeviceProof} from '@/lib/store-native';

type DeviceLease = {
  owner: string; login: string; root: string; until: number; periodEnd: number; plan: VerifiedAccount['planCode']; cancelAtPeriodEnd: boolean;
};

export function useAppleSessionAccess(session: Session | null, account: VerifiedAccount | null) {
  const [proof, setProof] = useState<DeviceLease | null>(null);
  const [clock, setClock] = useState(0);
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

  useEffect(() => {
    if (!eligible || !owner || !login || !root || !supportsAppleStoreState()) {
      setProof(null);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let revision = 0;
    let again = false;
    let freshQueued = false;
    let retries = 0;
    let lastLeaseEnd = 0;
    const offlineNow = () => navigator.onLine === false;
    function askDatabase() { window.dispatchEvent(new Event('unomesa:application-access-changed')); }
    function schedule(delay: number) {
      clearTimeout(timer);
      timer = setTimeout(() => { if (document.visibilityState === 'visible') void check(true); }, delay);
    }
    function retryPending() {
      const delays = [1500, 4000, 10_000, 25_000];
      if (retries < delays.length) schedule(delays[retries++]);
    }
    async function check(fresh: boolean) {
      if (controller.signal.aborted || offlineNow()) return;
      if (running) { again = true; freshQueued ||= fresh; return; }
      running = true;
      const current = revision;
      try {
        // The shell keeps its React session across Supabase token rotations.
        const userSession = (await supabase.auth.getSession()).data.session;
        if (!userSession || userSession.user.id !== owner || sessionTokenId(userSession.access_token) !== login) {
          if (!controller.signal.aborted) setProof(null);
          return;
        }
        if (fresh) invalidateAppleStoreState();
        const state = await readAppleStoreState({restaurantId: root!, accessToken: userSession.access_token, signal: controller.signal});
        if (controller.signal.aborted || current !== revision || offlineNow()) return;
        const periodEnd = Date.parse(state?.ends_at || '');
        const until = Math.min(Date.parse(state?.sandboxAccessUntil || ''), periodEnd);
        if (state?.verified && state.provider === 'apple' && state.mode === 'test' && state.status === 'active' && periodEnd > Date.now() &&
            (until > Date.now() || state.sandboxAccessPending === true)) {
          const granted = state.sandboxAccessPending !== true && until > Date.now();
          setProof({owner: owner!, login: login!, root: root!, until: granted ? until : 0, periodEnd, plan: state.plan, cancelAtPeriodEnd: state.cancel_at_period_end});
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
          if (lastLeaseEnd || snapshot.current?.sandboxAccessUntil) askDatabase();
          lastLeaseEnd = 0;
        }
      } catch (error) {
        if (controller.signal.aborted || current !== revision) return;
        setProof(null);
        const code = storeErrorCode(error);
        if (code === 'STORE_ACCOUNT_MISMATCH') {
          clearTimeout(timer);
          lastLeaseEnd = 0;
          if (snapshot.current?.sandboxAccessUntil) askDatabase();
        } else if (code === 'STORE_APPLE_SYNC_PENDING') {
          retryPending();
        } else if (snapshot.current?.sandboxAccessUntil || lastLeaseEnd > Date.now()) {
          // Some captive or disconnected networks still report navigator.onLine.
          schedule(15_000);
        }
      } finally {
        running = false;
        if (again && !controller.signal.aborted) { const fresh = freshQueued; again = false; freshQueued = false; void check(fresh); }
      }
    }
    const offline = () => { revision++; clearTimeout(timer); lastLeaseEnd = 0; setProof(null); };
    const visible = () => { if (document.visibilityState === 'visible') { retries = 0; void check(false); } };
    const retry = () => { retries = 0; if (document.visibilityState === 'visible') void check(true); };
    const changed = () => { void check(false); };
    void check(false);
    window.addEventListener('offline', offline);
    window.addEventListener('online', retry);
    window.addEventListener('unomesa:apple-verification-retry', retry);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('unomesa:apple-state-changed', changed);
    window.addEventListener('unomesa:subscription-purchased', changed);
    return () => {
      controller.abort(); clearTimeout(timer);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', retry);
      window.removeEventListener('unomesa:apple-verification-retry', retry);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('unomesa:apple-state-changed', changed);
      window.removeEventListener('unomesa:subscription-purchased', changed);
    };
  }, [eligible, owner, login, root, hasSandbox]);

  const scoped = proof?.owner === owner && proof?.login === login && proof?.root === root ? proof : null;
  const until = Math.min(Date.parse(databaseLease), scoped?.until ?? 0);
  const boundary = scoped?.until === 0 ? scoped.periodEnd : until;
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
  return {lease, confirming: !!(eligible && scoped && !lease && scoped.periodEnd > Date.now())};
}
