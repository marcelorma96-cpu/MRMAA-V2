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

// A terminal contract and a settled payment are independent facts at Lemon.
export async function readLemonPayment(subscriptionId: string, sub: {customer_id: unknown; order_id: unknown}) {
  const store = lemonStoreId();
  const invoices = await lemonRequest('/subscription-invoices', undefined, {
    'filter[subscription_id]': subscriptionId, 'filter[store_id]': store, 'page[size]': '1',
  });
  const invoice = requireTest(invoices.data[0], 'subscription-invoices');
  if (String(invoice.subscription_id) !== subscriptionId || String(invoice.customer_id) !== String(sub.customer_id)
      || String(invoice.store_id) !== store || invoice.currency !== 'USD') throw new Error('Invoice mismatch');
  let order = null;
  if (invoice.billing_reason === 'initial') {
    if (!/^\d+$/.test(String(sub.order_id))) throw new Error('Missing order');
    const response = await lemonRequest('/orders/' + sub.order_id);
    const attributes = requireTest(response.data, 'orders');
    if (String(response.data.id) !== String(sub.order_id) || String(attributes.store_id) !== store
        || String(attributes.customer_id) !== String(sub.customer_id)) throw new Error('Order mismatch');
    order = attributes;
  }
  const final = ['paid', 'void', 'refunded', 'partial_refund'].includes(invoice.status)
    && (!order || ['paid', 'refunded', 'partial_refund'].includes(order.status) || (order.status === 'failed' && invoice.status === 'void'));
  const wasPaid = final && invoice.status !== 'void';
  return {invoice, order, final, wasPaid};
}

export async function confirmLemonEnded(admin: any, restaurantId: string, account: LemonBinding): Promise<boolean> {
  const sub = await readBoundLemonSubscription(admin, restaurantId, account);
  return lemonSubscriptionEnded(sub) && (await readLemonPayment(account.external_subscription_id!, sub)).final;
}
