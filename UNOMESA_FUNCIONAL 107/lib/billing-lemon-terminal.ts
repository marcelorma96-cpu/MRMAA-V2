import { LEMON_TEST_MODE, lemonRequest, lemonStoreId, requireTest } from './lemon-squeezy';
import { lemonSubscriptionEnded } from './billing-subscription';

type LemonBinding = {
  owner_id: string; mode: string; external_subscription_id: string | null; external_customer_id: string | null;
};

// Called under the restaurant billing lease before moving to a different store.
export async function confirmLemonEnded(admin: any, restaurantId: string, account: LemonBinding): Promise<boolean> {
  const subscriptionId = account.external_subscription_id, customerId = account.external_customer_id;
  if (account.mode !== (LEMON_TEST_MODE ? 'test' : 'live') || !subscriptionId || !customerId ||
      !/^\d+$/.test(subscriptionId) || !/^\d+$/.test(customerId)) throw new Error('LEMON_SOURCE_BINDING');
  const [restaurant, checkout] = await Promise.all([
    admin.from('v2_restaurants').select('owner_id,lemon_subscription_id,lemon_customer_id').eq('id',restaurantId).single(),
    admin.from('v2_lemon_checkouts').select('owner_id,owner_email,customer_id,store_id')
      .eq('restaurant_id',restaurantId).eq('subscription_id',subscriptionId).single(),
  ]);
  const binding = checkout.data, root = restaurant.data, store = lemonStoreId();
  if (restaurant.error || checkout.error || !root || !binding || !account.owner_id ||
      root.owner_id !== account.owner_id || binding.owner_id !== account.owner_id ||
      root.lemon_subscription_id !== subscriptionId || root.lemon_customer_id !== customerId ||
      binding.customer_id !== customerId || binding.store_id !== store || !binding.owner_email) throw new Error('LEMON_SOURCE_BINDING');
  const response = await lemonRequest('/subscriptions/' + subscriptionId);
  const sub = requireTest(response.data, 'subscriptions');
  if (String(response.data.id) !== subscriptionId || String(sub.customer_id) !== customerId ||
      String(sub.store_id) !== store || String(sub.user_email).toLowerCase() !== binding.owner_email.toLowerCase()) {
    throw new Error('LEMON_SOURCE_IDENTITY');
  }
  return lemonSubscriptionEnded(sub);
}
