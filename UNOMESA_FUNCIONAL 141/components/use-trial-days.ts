"use client";
import {useEffect, useState} from 'react';
import {TRIAL_DAY_MS, trialDaysRemaining} from '@/lib/billing-presentation';

export function useTrialDays(endsAt: string | null) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const end = Date.parse(endsAt || '');
    if (!Number.isFinite(end)) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const remaining = end - Date.now();
      if (remaining > 0) timer = setTimeout(refresh, (remaining - 1) % TRIAL_DAY_MS + 1);
    }
    function refresh() {
      clearTimeout(timer);
      redraw(value => value + 1);
      schedule();
    }
    function onVisible() {
      if (document.visibilityState === 'visible') refresh();
    }
    schedule();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [endsAt]);
  return trialDaysRemaining(endsAt);
}
