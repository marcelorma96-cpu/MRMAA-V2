import { LEMON_TEST_MODE, lemonRequest, lemonStoreId, requireTest } from './lemon-squeezy';
import { lemonSubscriptionEnded } from './billing-subscription';

type LemonBinding = {
  owner_id: string; mode: string; external_subscription_id: string | null; external_customer_id: string | null;
};

// Read only the exact current binding under the restaurant billing lease.
export async function readBoundLemonSubscription(admin: any, restaurantId: string, account: LemonBinding) {
  const subscriptionId = account.external_subscription_id, customerId = account.external_customer_id;
  if (account.mode !== (LEMON_TEST_MODE ? 'test' : 'live') || !subscriptionId || !customerId ||
      !/^\d+$/.test(subscriptionId) || !/^\d+$/.test(customerId)) throw new Error('LEMON_SOURCE_BINDING');
  const [restaurant, checkout] = await Promise.all([
    admin.from('v2_restaurants').select('owner_id,lemon_subscription_id,lemon_customer_id').eq('id',restaurantId).single(),
    admin.from('v2_lemon_checkouts').select('restaurant_id,owner_id,owner_email,customer_id,store_id')
      .eq('subscription_id',subscriptionId).maybeSingle(),
  ]);
  const binding = checkout.data, root = restaurant.data, store = lemonStoreId();
  if (restaurant.error || checkout.error || !root || !account.owner_id || root.owner_id !== account.owner_id ||
      root.lemon_subscription_id !== subscriptionId || root.lemon_customer_id !== customerId) throw new Error('LEMON_SOURCE_BINDING');
  let ownerEmail: string;
  if (binding) {
    if (binding.restaurant_id !== restaurantId || binding.owner_id !== account.owner_id || binding.customer_id !== customerId ||
        binding.store_id !== store || !binding.owner_email) throw new Error('LEMON_SOURCE_BINDING');
    ownerEmail = binding.owner_email;
  } else {
    // SQL 25 imported canonical subscription/customer IDs independently of web
    // checkout history. Use the verified owner of that existing binding only.
    const owner = await admin.auth.admin.getUserById(account.owner_id);
    const user = owner.data?.user;
    if (owner.error || user?.id !== account.owner_id || !user.email_confirmed_at || !user.email) throw new Error('LEMON_SOURCE_BINDING');
    ownerEmail = user.email;
  }
  const response = await lemonRequest('/subscriptions/' + subscriptionId);
  const sub = requireTest(response.data, 'subscriptions');
  if (String(response.data.id) !== subscriptionId || String(sub.customer_id) !== customerId ||
      String(sub.store_id) !== store || String(sub.user_email).toLowerCase() !== ownerEmail.toLowerCase()) {
    throw new Error('LEMON_SOURCE_IDENTITY');
  }
  return sub;
}

export async function confirmLemonEnded(admin: any, restaurantId: string, account: LemonBinding): Promise<boolean> {
  return lemonSubscriptionEnded(await readBoundLemonSubscription(admin, restaurantId, account));
}
