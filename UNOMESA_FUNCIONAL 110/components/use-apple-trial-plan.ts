'use client';

import {useEffect, useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import type {VerifiedAccount} from '@/lib/account-access';
import {readAppleStoreState, supportsAppleStoreState} from '@/lib/apple-store-session';
import {storeErrorCode} from '@/lib/store-billing-message';
import {isPlan, PLANS, type PlanCode} from '@/lib/plans';

type StoreState = Awaited<ReturnType<typeof readAppleStoreState>>;
type TrialDisplay = {plan: PlanCode; until: number};
type SessionDisplay = TrialDisplay & {root: string; token: string};

function limitedPlan(authorized: PlanCode, purchased: PlanCode): PlanCode | null {
  const authorizedTier = PLANS.findIndex(plan => plan.code === authorized);
  const purchasedTier = PLANS.findIndex(plan => plan.code === purchased);
  if (authorizedTier < 0 || purchasedTier < 0) return null;
  return PLANS[Math.min(authorizedTier, purchasedTier)].code;
}

function currentTrial(account: VerifiedAccount | null, now: number) {
  return !!(account?.isOwner && account.canWrite && !account.trialExempt && !account.paidUntil &&
    account.subscriptionStatus === 'trialing' && Date.parse(account.trialEndsAt) > now);
}

function verifiedTrialDisplay(planCode: PlanCode, trialEndsAt: string, purchase: StoreState, now: number): TrialDisplay | null {
  if (!purchase?.verified || purchase.provider !== 'apple' || purchase.mode !== 'test' ||
      purchase.status !== 'active' || !isPlan(purchase.plan)) return null;
  const until = Math.min(Date.parse(trialEndsAt), Date.parse(purchase.ends_at || ''));
  if (!(until > now)) return null;
  // Sandbox selects which trial modules to display. The database remains the
  // authority on business access, billing period, branch slots and team limits.
  const plan = limitedPlan(planCode, purchase.plan);
  return plan ? {plan, until} : null;
}

export function useAppleTrialPlan(session: Session | null, account: VerifiedAccount | null): PlanCode | null {
  const [display, setDisplay] = useState<SessionDisplay | null>(null);
  const token = session?.access_token;
  const root = account?.billingRootId || account?.restaurantId;
  const eligible = currentTrial(account, Date.now());
  const planCode = account?.planCode;
  const trialEndsAt = account?.trialEndsAt;

  useEffect(() => {
    if (!eligible || !token || !root || !planCode || !trialEndsAt || !supportsAppleStoreState()) {
      setDisplay(null);
      return;
    }
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const refresh = async () => {
      const current = ++revision;
      try {
        const state = await readAppleStoreState({restaurantId: root, accessToken: token, signal: controller.signal});
        if (controller.signal.aborted || current !== revision) return;
        const result = verifiedTrialDisplay(planCode, trialEndsAt, state, Date.now());
        clearTimeout(timer);
        setDisplay(result ? {...result, root, token} : null);
        if (result) {
          timer = setTimeout(() => {
            setDisplay(null);
            void refresh();
          }, Math.min(result.until - Date.now() + 1, 2147483647));
        }
      } catch (error) {
        if (controller.signal.aborted || current !== revision) return;
        if (storeErrorCode(error) === 'STORE_ACCOUNT_MISMATCH') {
          clearTimeout(timer);
          setDisplay(null);
        }
        // StoreKit or the network may be offline. The last verified preview
        // expires on its original timer. A transient never widens real access.
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    window.addEventListener('mrmaa:billing-updated', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('mrmaa:billing-updated', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [eligible, root, token, planCode, trialEndsAt]);

  if (!eligible || !display || display.root !== root || display.token !== token || display.until <= Date.now()) return null;
  return account ? limitedPlan(account.planCode, display.plan) : null;
}
