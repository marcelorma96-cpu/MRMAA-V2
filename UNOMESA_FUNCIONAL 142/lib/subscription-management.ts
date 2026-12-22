import type { StoreProvider } from './store-catalog';

// The verified purchase provider decides where to manage a subscription.
// These destinations contain no session, purchase token, or payment credentials.
export const WEB_SUBSCRIPTION_URL = 'https://www.unomesa.com/login?billing=manage';
export const APPLE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';
export const ORIGINAL_PROVIDER_NOTICE = [
  'Los cambios de plan, la renovación y la cancelación se gestionan exclusivamente con el proveedor original, incluso si la suscripción vence.',
  'Plan changes, renewal, and cancellation stay with the original provider, even after the subscription expires.',
] as const;
const destinations = {
  stripe: WEB_SUBSCRIPTION_URL,
  lemon_squeezy: WEB_SUBSCRIPTION_URL,
  apple: APPLE_SUBSCRIPTIONS_URL,
  google_play: 'https://play.google.com/store/account/subscriptions',
} as const;

export function subscriptionManagement(provider: string | null, native: StoreProvider | null, shell = !!native) {
  if (provider !== 'stripe' && provider !== 'lemon_squeezy' && provider !== 'apple' && provider !== 'google_play') return null;
  // The web management page can also start a checkout. Keep it outside mobile storefronts.
  if (shell && (provider === 'stripe' || provider === 'lemon_squeezy' || (provider === 'google_play' && native !== 'google_play'))) return null;
  if (native && provider === native) return { kind: 'native' as const, provider };
  return { kind: 'link' as const, provider, href: destinations[provider] };
}
