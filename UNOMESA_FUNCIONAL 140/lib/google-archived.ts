import { createHash } from 'node:crypto';

// Called only under the current restaurant's billing lease, after Google's GET
// for this exact saved token returned 410 subscriptionNoLongerAvailable.
export async function confirmGoogleArchive(admin:any,rid:string,lease:string,account:any,reference:string) {
 const external=createHash('sha256').update(reference).digest('hex');
 if(account?.provider!=='google_play' || account.mode!=='live' || account.external_subscription_id!==external ||
   !account.owner_id || !['basic','intermediate','advanced'].includes(account.plan_code) ||
   !['month','year'].includes(account.billing_cycle))return false;
 const purchase=await admin.from('v2_store_purchases').select('product_id,purchase_reference,verified_until')
  .eq('restaurant_id',rid).eq('provider','google_play').eq('mode','live').eq('external_id',external).maybeSingle();
 if(purchase.error)throw purchase.error;
 const row=purchase.data;
 if(row?.purchase_reference!==reference || !row.product_id ||
   !(Date.parse(row.verified_until)<Date.now()-60*86400000))return false;
 const restaurant=await admin.from('v2_restaurants').select('owner_id,billing_parent_id,access_status,lemon_subscription_id,stripe_subscription_id,billing_current_period_end,grace_ends_at')
  .eq('id',rid).eq('owner_id',account.owner_id).maybeSingle();
 if(restaurant.error)throw restaurant.error;
 const r=restaurant.data;
 if(!r || r.billing_parent_id || ['suspended','deleted'].includes(r.access_status) ||
   r.lemon_subscription_id || r.stripe_subscription_id || Date.parse(r.billing_current_period_end)>Date.now() ||
   Date.parse(r.grace_ends_at)>Date.now())return false;
 const exempt=await admin.rpc('v2_billing_exempt',{p_restaurant:rid});
 if(exempt.error)throw exempt.error;
 if(exempt.data!==false)return false;
 const result=await admin.rpc('v2_store_apply',{p_restaurant:rid,p_lease:lease,p_provider:'google_play',p_mode:'live',
  p_external:external,p_reference:reference,p_product:row.product_id,p_plan:account.plan_code,p_cycle:account.billing_cycle,
  p_active:false,p_until:row.verified_until,p_cancel:true,p_replace:false,p_ended:true});
 if(result.error)throw result.error;
 return result.data===true;
}
