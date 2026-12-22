const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const output={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/billing-presentation.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:output,exports:output.exports,Date,Number});
const {billingPresentation:view}=output.exports,now=Date.parse('2026-10-09T00:00:00Z');
test('expired paid subscription shows the paid date and never promises continued access',()=>{
 const account={can_write:false,billing_current_period_end:'2026-10-03',trial_ends_at:'2026-09-20',billing_cancel_at_period_end:true};
 const before=JSON.stringify(account),p=view(account,now);
 assert.equal(p.end,Date.parse('2026-10-03'));assert.equal(p.ended,true);assert.equal(p.paid,true);assert.equal(p.renewal,'cancelled');assert.equal(JSON.stringify(account),before);
});
test('continued paid access requires both permission and an unexpired period',()=>{
 const a={can_write:true,billing_current_period_end:'2026-11-03',billing_cancel_at_period_end:true};
 assert.equal(view(a,now).renewal,'through-period');assert.equal(view({...a,can_write:false},now).renewal,'cancelled');
 assert.equal(view(a,Date.parse(a.billing_current_period_end)).renewal,'cancelled');
});
test('invalid or absent dates never become epoch dates or crash formatting; exemptions keep no payment deadline',()=>{
 assert.equal(view({},now).end,null);assert.equal(view({trial_ends_at:'invalid'},now).end,null);
 const p=view({trial_ends_at:'2026-10-03'},now);assert.equal(p.paid,false);assert.equal(p.trialEnded,true);
 const free=view({trial_exempt:true,billing_cancel_at_period_end:true,trial_ends_at:'2026-10-03'},now);assert.equal(free.end,null);assert.equal(free.renewal,null);
});

test('remaining trial days use the stored expiration and round up through the last partial day',()=>{
 const {accountTrialEnd,trialDaysRemaining,trialDaysText}=output.exports;
 const start=Date.parse('2026-11-28T23:20:00-06:00'), day=86400000;
 const account={subscription_status:'trialing',can_write:true,trial_ends_at:new Date(start+10*day).toISOString()};
 const end=accountTrialEnd(account);
 for(const [elapsed,days] of [[0,10],[day-1,10],[day,9],[9*day,1],[10*day-1,1],[10*day,0],[12*day,0]])
   assert.equal(trialDaysRemaining(end,start+elapsed),days);
 assert.equal(trialDaysRemaining('invalid',start),0);
 for (const patch of [{can_write:false},{trial_exempt:true},{billing_current_period_end:end},{subscription_status:'active'},{subscription_status:'past_due'},{subscription_status:'cancelled'}])
   assert.equal(accountTrialEnd({...account,...patch}),null);
 assert.equal(trialDaysText(10,false),'Quedan 10 días de prueba gratuita');
 assert.equal(trialDaysText(1,true),'1 day left in your free trial');
});

test('management follows the recorded provider and distinguishes verified expiry from permission to switch',()=>{
 const {managementProvider,sourceEnded,providerNeedsConfirmation,subscriptionLabel}=output.exports;
 const ended={management_provider:'apple',provider:'google_play',source_ended:true,can_switch_provider:false,has_subscription:true};
 assert.equal(managementProvider(ended),'apple');
 assert.equal(managementProvider({provider:'apple',management_provider:null}),null);
 assert.equal(managementProvider({provider:'apple'}),'apple');
 assert.equal(managementProvider({previous_provider:'lemon_squeezy'}),'lemon_squeezy');
 assert.equal(sourceEnded(ended),true);
 assert.equal(providerNeedsConfirmation({subscription_status:'cancelled'},ended),false);
 assert.equal(subscriptionLabel({},ended,true),'Subscription ended');
 assert.equal(sourceEnded({...ended,source_ended:false,can_switch_provider:true}),false);
});
