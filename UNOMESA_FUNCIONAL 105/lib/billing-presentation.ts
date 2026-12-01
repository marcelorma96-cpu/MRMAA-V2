/** Display dates only. Authorization still comes exclusively from the billing service. */
export function billingPresentation(account: {
 trial_exempt?: boolean; can_write?: boolean; trial_ends_at?: string | null;
 billing_current_period_end?: string | null; billing_cancel_at_period_end?: boolean;
}, now = Date.now()) {
 const paid = Date.parse(account.billing_current_period_end || '');
 const trial = Date.parse(account.trial_ends_at || '');
 const hasPaidDate = Number.isFinite(paid), hasTrialDate = Number.isFinite(trial);
 const end = account.trial_exempt ? null : hasPaidDate ? paid : hasTrialDate ? trial : null;
 return {
  end, paid: hasPaidDate, ended: end !== null && end <= now,
  trialEnded: !account.trial_exempt && hasTrialDate && trial <= now,
  renewal: account.trial_exempt || !account.billing_cancel_at_period_end ? null
    : account.can_write && hasPaidDate && paid > now ? 'through-period' : 'cancelled',
 } as const;
}

export type BillingSource = {
  provider?: string | null; mode?: string | null; can_checkout?: boolean;
  has_subscription?: boolean; can_switch_provider?: boolean; checkout_pending?: boolean;
  previous_provider?: string | null; payment_pending?: boolean; resume_checkout?: boolean;
};

export function providerName(provider: string | null | undefined, en: boolean) {
  switch (provider) {
    case 'apple': return 'Apple App Store';
    case 'google_play': return 'Google Play';
    case 'lemon_squeezy': return en ? 'UnoMesa website · Lemon Squeezy' : 'web de UnoMesa · Lemon Squeezy';
    default: return null;
  }
}

export function subscriptionLabel(account: {
  trial_exempt?: boolean; can_write?: boolean; trial_ends_at?: string | null;
  subscription_status?: string; billing_current_period_end?: string | null;
  grace_ends_at?: string | null;
}, source: BillingSource, en: boolean, now = Date.now()) {
  const text = (es: string, english: string) => en ? english : es;
  const view = billingPresentation(account, now);
  if (account.trial_exempt) return text('Acceso sin pagos', 'Complimentary access');
  if (source.checkout_pending) return text('Verificando compra', 'Verifying purchase');
  if (source.can_switch_provider && (source.has_subscription !== false || source.previous_provider))
    return text('Suscripción finalizada', 'Subscription ended');
  if (account.subscription_status === 'past_due' && Date.parse(account.grace_ends_at || '') > now)
    return text('Período de gracia', 'Grace period');
  if (account.subscription_status === 'past_due') return text('Pago pendiente', 'Payment pending');
  if (view.paid && !view.ended && account.can_write && account.subscription_status !== 'cancelled')
    return text('Activa', 'Active');
  if (view.paid && source.has_subscription && source.can_switch_provider === false)
    return text('Pendiente de verificación', 'Awaiting verification');
  if (view.paid && view.ended) return text('Período vencido', 'Period ended');
  if (!view.paid && account.can_write && !view.trialEnded) return text('Prueba gratuita', 'Free trial');
  return text('Inactiva', 'Inactive');
}


// A known subscription can still renew or recover in its original store after
// the last paid date. A missing date or an inactive label is not switch approval.
export function providerNeedsConfirmation(account: {
  subscription_status?: string; billing_current_period_end?: string | null;
}, source: BillingSource, now=Date.now()) {
  if (source.has_subscription !== true || source.can_switch_provider !== false) return false;
  return account.subscription_status === 'past_due' || account.subscription_status === 'cancelled' ||
    Date.parse(account.billing_current_period_end || '') <= now;
}
