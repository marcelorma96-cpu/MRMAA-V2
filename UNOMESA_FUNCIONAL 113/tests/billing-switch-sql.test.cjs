const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const definitions = require('./fixtures/billing-diagnostic-2026-11-28.json').definitions;
const migration = readFileSync('78_CAMBIO_DE_PLATAFORMA_AL_VENCER.sql','utf8');

test('verified terminal source transfers under one lease, with independent history, checkout epochs and account isolation', async t => {
 const db = new PGlite();
 t.after(()=>db.close());
 const one=async(sql,args=[]) => Object.values((await db.query(sql,args)).rows[0])[0];
 const val=(sql,args)=>one('select '+sql,args);
 await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table v2_restaurants(id uuid primary key,owner_id uuid not null,billing_parent_id uuid,
   exempt boolean default false,billing_enforcement_enabled boolean default true,
   access_status text default 'active',trial_ends_at timestamptz default now()+interval '3 days',
   subscription_status text default 'cancelled',billing_current_period_end timestamptz default now()-interval '1 day',
   grace_ends_at timestamptz,billing_cancel_at_period_end boolean default true,
   lemon_subscription_id text,lemon_customer_id text,stripe_subscription_id text,
   plan_code text default 'basic',billing_cycle text default 'month');
  create table v2_payment_accounts(restaurant_id uuid primary key,owner_id uuid not null,provider text not null,mode text not null,
    external_subscription_id text,external_customer_id text,plan_code text,billing_cycle text);
  create table v2_billing_state(restaurant_id uuid primary key,lease_token uuid,lease_until timestamptz,pending_plan_change jsonb);
  create table v2_lemon_checkouts(id uuid primary key default gen_random_uuid(),restaurant_id uuid,subscription_id text,expires_at timestamptz,created_at timestamptz default clock_timestamp());
  create function v2_billing_exempt_single(rid uuid) returns boolean language sql as 'select exempt from public.v2_restaurants where id=rid';
  create function v2_billing_exempt(rid uuid) returns boolean language sql as 'select public.v2_billing_exempt_single(rid)';
  create function v2_mfa_session_allowed() returns boolean language sql as 'select true';
  create function v2_account_billing(p_restaurant uuid) returns jsonb language sql as $$
    select jsonb_build_object('id',r.id,'is_owner',r.owner_id::text=current_setting('test.uid',true))
     from public.v2_restaurants r where r.id=p_restaurant and current_setting('test.member',true)='yes'$$;
  create function v2_lemon_apply(text,timestamptz,uuid,uuid,text,text,text,text,text,text,timestamptz,boolean,timestamptz)
    returns boolean language plpgsql as $$begin return true; end$$;
  create function v2_branch_apply_capacity(uuid,uuid,text,text,integer) returns boolean language sql as 'select true';
 `);
 await db.exec(definitions.v2_billing_can_write_single);
 for(const file of ['55_SUSCRIPCIONES_APPLE_GOOGLE.sql','76_APPLE_COMPRAS_PRODUCCION_Y_SANDBOX.sql','77_FIN_PRUEBA_TRAS_COMPRA_MOVIL.sql'])
  await db.exec(readFileSync(file,'utf8'));
 // Historical Apple eligibility queries both business and store rows. All IDs here are synthetic.
 const owner=randomUUID(),r=randomUUID(),other=randomUUID(),lease=randomUUID(),otherOwner=randomUUID();
 const run=(sql,args=[])=>db.query(sql,args);
 await run('insert into v2_restaurants(id,owner_id) values($1,$2),($3,$4)',[r,owner,other,otherOwner]);
 await run("insert into v2_billing_state values($1,$2,now()+interval '15 min',null)",[r,lease]);
 await run("insert into v2_payment_accounts values($1,$2,'apple','live','100',null,'basic','month')",[r,owner]);
 await run("insert into v2_store_purchases values('apple','live','100',$1,'100','com.unomesa.basic.month',true,now()-interval '1 day',now())",[r]);
 await val("set_config('test.uid',$1,false)",[owner]); await val("set_config('test.member','yes',false)");
 const business=()=>one('select jsonb_agg(to_jsonb(t) order by id) from v2_restaurants t');
 const source=()=>val('v2_billing_source($1)',[r]);
 const snapshot=await business();
 await db.exec(migration);await db.exec(migration);
 assert.deepEqual(await business(),snapshot);
 assert.equal(await one('select count(*)::int from v2_billing_source_history'),0);
 const firstPlayMigration=readFileSync('79_PRIMER_INTENTO_GOOGLE_PLAY.sql','utf8');
 await db.exec(firstPlayMigration);await db.exec(firstPlayMigration);
 assert.deepEqual(await business(),snapshot);
 const pendingPlayMigration=readFileSync('81_PAGO_PENDIENTE_GOOGLE_PLAY.sql','utf8');
 await db.exec(pendingPlayMigration);await db.exec(pendingPlayMigration);
 assert.deepEqual(await business(),snapshot);
 for(const role of ['anon','authenticated']){
  assert.equal(await val("has_function_privilege($1,'v2_google_bind_pending_reference(uuid,uuid,uuid,timestamptz,uuid,uuid,text)','execute')",[role]),false);
  assert.equal(await val("has_table_privilege($1,'v2_google_pending_references','select')",[role]),false);
 }
 const recoverAppleMigration=readFileSync('80_RECUPERAR_INTENTO_APPLE.sql','utf8');
 await db.exec(recoverAppleMigration);await db.exec(recoverAppleMigration);
 assert.deepEqual(await business(),snapshot);
 for(const role of ['anon','authenticated']){
  assert.equal(await val("has_function_privilege($1,'v2_apple_abandon_checkout(uuid,uuid,uuid,uuid,text)','execute')",[role]),false);
  assert.equal(await val("has_table_privilege($1,'v2_apple_checkout_abandonments','select')",[role]),false);
 }
 // An existing Play row from an earlier release does not prove whether that device paid.
 const firstPlay=(root=r,who=owner,lock=lease,attempt=randomUUID())=>val('v2_billing_first_google_attempt($1,$2,$3,$4)',[root,who,lock,attempt]);
 await assert.rejects(firstPlay(),/BILLING_SOURCE_CHANGED/);
 for(const role of ['authenticated','anon'])assert.equal(await val("has_function_privilege($1,'v2_billing_first_google_attempt(uuid,uuid,uuid,uuid)','execute')",[role]),false);
 await run('begin');
 await run("insert into v2_billing_state values($1,$2,now()+interval '1 hour',null)",[other,lease]);
 await val("set_config('test.uid',$1,false)",[otherOwner]);
 await run("insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode) values($1,$2,'google_play','live')",[other,otherOwner]);
 // Roll back this intentionally ambiguous fixture, including the failed statement.
 await run('savepoint legacy');
 await assert.rejects(firstPlay(other,otherOwner),/BILLING_SOURCE_CHANGED/);
 await run('rollback to savepoint legacy');
 await run('rollback');
 await run('begin');
 await run("insert into v2_billing_state values($1,$2,now()+interval '1 hour',null)",[other,lease]);
 await val("set_config('test.uid',$1,false)",[otherOwner]);
 const firstNonce=randomUUID(),secondNonce=randomUUID();
 const trialProof=()=>val('v2_billing_source($1)',[other]);
 const trialAction=(verb,epoch,nonce)=>val('v2_billing_'+verb+'($1,$2,$3,$4,$5,$6)',[other,otherOwner,lease,'google_play',epoch,nonce]);
 const reprepare=(epochNonce)=>val("v2_billing_switch_mobile($1,$2,$3,'google_play','live',null,'google_play','live',$4)",[other,otherOwner,lease,epochNonce]);
 const firstTrialToApple=()=>val("v2_billing_switch_mobile($1,$2,$3,'google_play','live',null,'apple','live',$4)",[other,otherOwner,lease,randomUUID()]);
 const initialPlay=await firstPlay(other,otherOwner,lease,firstNonce);
 assert.equal((await trialProof()).can_switch_provider,true); // Abandoned before any sheet was invoked.
 assert.equal((await trialProof()).has_subscription,false);
 await run('savepoint beforeArm');
 const beforeArmRetry=await reprepare(randomUUID());
 assert.notEqual(beforeArmRetry.switchStartedAt,initialPlay.switchStartedAt);
 assert.equal(await trialAction('arm_handoff',initialPlay.switchStartedAt,firstNonce),false);
 await run('rollback to savepoint beforeArm');
 assert.equal(await trialAction('arm_handoff',initialPlay.switchStartedAt,firstNonce),true);
 assert.equal((await trialProof()).can_switch_provider,false); // Unknown result, including a closed app.
 await run('savepoint inFlight');
 const newer=await reprepare(secondNonce);
 assert.equal(newer.resumed,true);
 assert.equal(await trialAction('arm_handoff',newer.switchStartedAt,secondNonce),true);
 assert.equal(await trialAction('release_handoff',initialPlay.switchStartedAt,firstNonce),true);
 assert.equal((await trialProof()).can_switch_provider,false); // Another device may still complete a payment.
 assert.equal(await trialAction('mark_handoff_pending',newer.switchStartedAt,secondNonce),true);
 assert.equal(await trialAction('release_handoff',newer.switchStartedAt,secondNonce),false);
 assert.equal((await trialProof()).payment_pending,true);
 await run('rollback to savepoint inFlight');
 await run('savepoint pendingToken');
 const playToken=initialPlay.accountToken, knownRef='synthetic-reference';
 const bindPending=(ref=knownRef,account=playToken,ep=initialPlay.switchStartedAt,nonce=firstNonce)=>
  val('v2_google_bind_pending_reference($1,$2,$3,$4,$5,$6,$7)',[other,otherOwner,lease,ep,nonce,account,ref]);
 assert.equal(await bindPending(),false); // Native sheet is still in flight.
 assert.equal(await trialAction('mark_handoff_pending',initialPlay.switchStartedAt,firstNonce),true);
 assert.equal(await bindPending(knownRef,randomUUID()),false); // Foreign Play account.
 assert.equal(await bindPending(knownRef,playToken,'2000-01-01Z'),false);
 assert.equal(await bindPending(knownRef,playToken,initialPlay.switchStartedAt,randomUUID()),false);
 assert.equal(await bindPending(),true);
 assert.equal(await bindPending(),true);
 assert.equal(await bindPending('a-different-reference'),false);
 assert.equal((await trialProof()).can_switch_provider,false);
 assert.equal(await trialAction('resolve_handoff',initialPlay.switchStartedAt,firstNonce),true);
 assert.equal((await trialProof()).can_switch_provider,true);
 const newEpoch=await reprepare(secondNonce);
 assert.equal(await trialAction('arm_handoff',newEpoch.switchStartedAt,secondNonce),true);
 assert.equal(await trialAction('mark_handoff_pending',newEpoch.switchStartedAt,secondNonce),true);
 assert.equal(await bindPending(knownRef,playToken,newEpoch.switchStartedAt,secondNonce),false); // Old token cannot release a new attempt.
 assert.equal(await trialAction('resolve_handoff',initialPlay.switchStartedAt,firstNonce),false);
 assert.equal((await trialProof()).can_switch_provider,false);
 await run('rollback to savepoint pendingToken');
 const purchaseTime=new Date(initialPlay.switchStartedAt).toISOString();
 assert.equal(await val("v2_billing_authorize_handoff_receipt($1,$2,'google_play','live','verified-play',$3,$4)",[other,lease,initialPlay.switchStartedAt,purchaseTime]),true);
 assert.equal(await val("v2_store_apply($1,$2,'google_play','live','verified-play','token','basic','basic','month',true,now()+interval '1 month',false,false,false)",[other,lease]),true);
 assert.equal((await trialProof()).has_subscription,true);
 assert.equal((await trialProof()).can_switch_provider,false);
 assert.equal(await one('select subscription_status from v2_restaurants where id=$1',[other]),'active');
 assert.equal(await trialAction('release_handoff',initialPlay.switchStartedAt,firstNonce),false); // A later cancellation callback cannot undo the subscription.
 await run('rollback to savepoint inFlight');
 assert.equal(await trialAction('release_handoff',initialPlay.switchStartedAt,firstNonce),true);
 assert.equal((await trialProof()).can_switch_provider,true);
 const nextStore=await firstTrialToApple();
 assert.equal((await trialProof()).previous_provider,null); // No paid history was invented.
 await run('savepoint changedStore');
 await assert.rejects(val("v2_store_apply($1,$2,'google_play','live','late','reference','basic','basic','month',true,now()+interval '1 month',false,false,false)",[other,lease]),/STORE_BINDING/);
 await run('rollback to savepoint changedStore');
 assert.ok(nextStore.accountToken);
 assert.equal(await one('select count(*)::int from v2_store_purchases where restaurant_id=$1',[other]),0);
 assert.deepEqual(await business(),snapshot);
 await run('rollback');
 assert.equal((await source()).can_switch_provider,true);
 const opts=[r,owner,lease,'apple','live','100','google_play','live'];
 const sw=(args=opts)=>val('v2_billing_switch_checkout($1,$2,$3,$4,$5,$6,$7,$8)',args);
 const mob=(args,attempt=randomUUID())=>val('v2_billing_switch_mobile($1,$2,$3,$4,$5,$6,$7,$8,$9)',[...args,attempt]);
 await assert.rejects(sw([r,otherOwner,...opts.slice(2)]),/STORE_ACCESS/);
 await assert.rejects(sw([r,owner,randomUUID(),...opts.slice(3)]),/STORE_LOCK/);
 await assert.rejects(sw([r,owner,lease,'apple','live','999',...opts.slice(6)]),/BILLING_SOURCE_CHANGED/);
 await assert.rejects(sw([...opts.slice(0,7),'test']),/BILLING_SWITCH_TARGET/);
 const blocked=async(table,set,undo,where='restaurant_id')=>{
  await run('update '+table+' set '+set+' where '+where+'=$1',[r]);
  assert.notEqual((await source()).can_switch_provider,true,set);
  await assert.rejects(sw(),/BILLING_SOURCE_NOT_ENDED|STORE_ACCESS|BILLING_SOURCE_CHANGED/);
  await run('update '+table+' set '+undo+' where '+where+'=$1',[r]);
 };
 await blocked('v2_restaurants',"subscription_status='active',billing_current_period_end=now()+interval '1 day'","subscription_status='cancelled',billing_current_period_end=now()-interval '1 day'",'id');
 await blocked('v2_restaurants',"grace_ends_at=now()+interval '1 hour'","grace_ends_at=null",'id');
 await blocked('v2_restaurants','exempt=true','exempt=false','id');
 await blocked('v2_store_purchases','is_ended=false','is_ended=true');
 await blocked('v2_payment_accounts',"mode='test'","mode='live'");
 await blocked('v2_billing_state',"pending_plan_change='{}'::jsonb","pending_plan_change=null");
 await run("insert into v2_lemon_checkouts(restaurant_id,expires_at) values($1,now()+interval '1 min')",[r]);
 assert.equal((await source()).can_switch_provider,false);await assert.rejects(sw(),/BILLING_SOURCE_NOT_ENDED/);
 await run("update v2_lemon_checkouts set expires_at=now()-interval '1 min' where restaurant_id=$1",[r]);
 await val("set_config('test.uid',$1,false)",[otherOwner]);
 assert.equal((await source()).can_switch_provider,undefined);
 await val("set_config('test.uid',$1,false)",[owner]);
 for(const role of ['authenticated','anon']) {
  assert.equal(await val("has_table_privilege($1,'public.v2_billing_source_history','select')",[role]),false);
  for(const fn of ['v2_billing_switch_checkout(uuid,uuid,uuid,text,text,text,text,text)','v2_billing_switch_mobile(uuid,uuid,uuid,text,text,text,text,text,uuid)',
   'v2_billing_arm_handoff(uuid,uuid,uuid,text,timestamptz,uuid)','v2_billing_release_handoff(uuid,uuid,uuid,text,timestamptz,uuid)','v2_billing_mark_handoff_pending(uuid,uuid,uuid,text,timestamptz,uuid)','v2_billing_resolve_handoff(uuid,uuid,uuid,text,timestamptz,uuid)','v2_billing_mark_lemon_terminal(uuid,uuid,text,text,boolean)'])
    assert.equal(await val("has_function_privilege($1,$2,'execute')",[role,fn]),false);
 }
 const beforeTransfer=await business();
 const playAttempt=randomUUID(),first=await mob(opts,playAttempt);
 const change=(action,provider,epoch,nonce)=>val('v2_billing_'+action+'($1,$2,$3,$4,$5,$6)',[r,owner,lease,provider,epoch,nonce]);
 assert.ok(first.accountToken && first.switchStartedAt && !first.resumed);
 assert.equal((await source()).checkout_pending,false);
 assert.equal((await source()).previous_provider,'apple');
 assert.equal((await source()).can_switch_provider,true); // App closed before payment sheet was armed.
 assert.equal(await val('v2_billing_can_write_single($1)',[r]),false);
 await assert.rejects(sw(),/BILLING_SOURCE_CHANGED/);
 assert.deepEqual(await business(),beforeTransfer);
 assert.equal(await one('select count(*)::int from v2_store_purchases'),1);
 assert.equal(await one("select (account_snapshot->>'external_subscription_id') from v2_billing_source_history"),'100');

 const toApple=[r,owner,lease,'google_play','live',null,'apple','live'];
 const abandoned=randomUUID();
 const beforeSheet=await mob(toApple,abandoned); // Even Apple/Play can change before arming; old nonce cannot race the newer checkout.
 assert.equal(await change('arm_handoff','google_play',first.switchStartedAt,playAttempt),false);
 assert.equal((await source()).can_switch_provider,true);
 const toGoogle=[r,owner,lease,'apple','live',null,'google_play','live'];
 const a=randomUUID(),forward=await mob(toGoogle,a);
 assert.equal(await change('arm_handoff','apple',beforeSheet.switchStartedAt,abandoned),false);
 assert.equal(await change('arm_handoff','google_play',forward.switchStartedAt,a),true);
 assert.equal(await change('arm_handoff','google_play',forward.switchStartedAt,a),false);
 assert.equal((await source()).resume_checkout,true);
 assert.equal((await source()).can_switch_provider,false);
 const b=randomUUID(),again=await mob([r,owner,lease,'google_play','live',null,'google_play','live'],b);
 assert.equal(again.resumed,true);assert.equal(again.switchStartedAt,forward.switchStartedAt);
 assert.equal(await change('arm_handoff','google_play',again.switchStartedAt,b),true);
 assert.equal(await change('release_handoff','google_play',forward.switchStartedAt,a),true);
 assert.equal((await source()).can_switch_provider,false); // Late cancellation from older sheet.
 assert.equal(await change('mark_handoff_pending','google_play',again.switchStartedAt,b),true);
 assert.equal((await source()).payment_pending,true);
 assert.equal((await source()).resume_checkout,false);
 assert.equal(await change('release_handoff','google_play',again.switchStartedAt,b),false);
 await assert.rejects(mob(toApple),/BILLING_SOURCE_NOT_ENDED/);
 await assert.rejects(mob([r,owner,lease,'google_play','live',null,'google_play','live']),/BILLING_PAYMENT_PENDING/);
 assert.equal(await change('resolve_handoff','google_play',again.switchStartedAt,b),true);
 assert.equal((await source()).can_switch_provider,true);
 const oldEpoch=again.switchStartedAt;
 const attempt=randomUUID(),second=await mob(toApple,attempt);
 assert.equal(second.accountToken,first.accountToken);
 assert.equal(await change('release_handoff','google_play',oldEpoch,b),false);
 assert.equal((await source()).previous_provider,'apple');
 assert.equal(await change('arm_handoff','apple',second.switchStartedAt,attempt),true);
 assert.equal((await source()).can_switch_provider,false);
 // Legacy Apple handoff after a commercial subscription ended. Capture every
 // outstanding attempt. Confirming on one device cannot discard a newer store sheet.
 const recover=(challenge=null,evidence=null,rid=r,who=owner,lock=lease)=>
  val('v2_apple_abandon_checkout($1,$2,$3,$4,$5)',[rid,who,lock,challenge,evidence]);
 await assert.rejects(recover(null,null,r,otherOwner),/STORE_ACCESS/);
 await assert.rejects(recover(null,null,r,owner,randomUUID()),/STORE_LOCK/);
 const oldInspect=await recover();
 assert.equal(oldInspect.accountToken,second.accountToken);
 const fresh=await recover();
 assert.notEqual(fresh.challenge,oldInspect.challenge);
 await assert.rejects(recover(oldInspect.challenge,'store_restore'),/BILLING_RECOVERY_CHANGED/);
 await assert.rejects(recover(fresh.challenge,null),/BILLING_RECOVERY_CONFIRM/);
 await assert.rejects(recover(fresh.challenge,'unchecked'),/BILLING_RECOVERY_CONFIRM/);
 const counts=()=>one("select jsonb_build_array((select count(*) from v2_store_purchases),(select count(*) from v2_mobile_handoff_attempts),(select count(*) from v2_billing_source_history))");
 const previousCounts=await counts();
 await run('begin');
 await change('mark_handoff_pending','apple',second.switchStartedAt,attempt);
 await run('savepoint pending');
 await assert.rejects(recover(fresh.challenge,'store_restore'),/BILLING_RECOVERY_PENDING/);
 await run('rollback');
 await run('begin');
 await val("v2_billing_authorize_handoff_receipt($1,$2,'apple','live','current',$3,$4)",[r,lease,second.switchStartedAt,new Date(second.switchStartedAt).toISOString()]);
 await assert.rejects(recover(fresh.challenge,'owner_checked_history'),/BILLING_RECOVERY_PENDING/);
 await run('rollback');
 await run('begin');
 const raceAttempt=randomUUID();
 const race=await mob([r,owner,lease,'apple','live',null,'apple','live'],raceAttempt);
 assert.equal(race.resumed,true);
 await assert.rejects(recover(fresh.challenge,'store_restore'),/BILLING_RECOVERY_CHANGED/);
 await run('rollback');
 await run('begin');
 await run("update v2_apple_checkout_abandonments set requested_at=clock_timestamp()-interval '11 minutes' where challenge=$1",[fresh.challenge]);
 await assert.rejects(recover(fresh.challenge,'owner_checked_history'),/BILLING_RECOVERY_CHANGED/);
 await run('rollback');
 await run('begin');
 assert.deepEqual(await recover(fresh.challenge,'owner_checked_history'),{released:true});
 assert.equal((await source()).can_switch_provider,true);
 assert.deepEqual(await business(),beforeTransfer);
 assert.deepEqual(await counts(),previousCounts);
 assert.equal(await one('select evidence from v2_apple_checkout_abandonments where challenge=$1',[fresh.challenge]),'owner_checked_history');
 // Provider selection and starting a new charge are separate actions.
 assert.equal(await sw([r,owner,lease,'apple','live',null,'lemon_squeezy','live']),true);
 assert.deepEqual(await recover(fresh.challenge,'owner_checked_history'),{released:true}); // A network retry cannot release a newer checkout.
 assert.equal((await source()).can_switch_provider,false);
 await run('rollback');
 await run('begin');
 assert.deepEqual(await recover(fresh.challenge,'store_restore'),{released:true});
 assert.equal((await source()).can_switch_provider,true);
 await run('rollback');
 assert.equal(await change('release_handoff','apple',second.switchStartedAt,attempt),true);
 assert.equal((await source()).can_switch_provider,true);
 // An old server worker cannot rebind a live receipt at the start of this handoff.
 const directApply=()=>val("v2_apple_apply($1,$2,$3,'live','100','100','com.unomesa.basic.month','basic','month',true,now()+interval '1 day',false,false,false,1,null)",[r,lease,second.accountToken]);
 await assert.rejects(directApply(),/BILLING_HANDOFF_PROOF/);
 const approve=(epoch,stamp)=>val("v2_billing_authorize_handoff_receipt($1,$2,'apple','live','100',$3,$4)",[r,lease,epoch,stamp]);
 await assert.rejects(approve(oldEpoch,second.switchStartedAt),/BILLING_SOURCE_CHANGED/);
 await assert.rejects(approve(second.switchStartedAt,oldEpoch),/BILLING_SOURCE_CHANGED/);
 await run('begin');
 assert.equal(await approve(second.switchStartedAt,new Date(second.switchStartedAt).toISOString()),true);
 assert.equal(await directApply(),true);
 assert.equal(await val('v2_billing_can_write_single($1)',[r]),true);
 await run('rollback'); // Exercise later transitions from the same fixture.
 const next=[r,owner,lease,'apple','live',null,'lemon_squeezy','live'];
 assert.equal(await sw(next),true);
 assert.equal((await source()).can_switch_provider,false);
 await run("update v2_payment_accounts set switch_started_at=now()-interval '1 hour' where restaurant_id=$1",[r]);
 assert.equal((await source()).can_switch_provider,true);
 // Once a Lemon purchase exists, only provider-attested terminal status permits switching.
 await run("update v2_payment_accounts set external_subscription_id='800',external_customer_id='8' where restaurant_id=$1",[r]);
 await run("update v2_restaurants set lemon_subscription_id='800',lemon_customer_id='8' where id=$1",[r]);
 const mark=value=>val("v2_billing_mark_lemon_terminal($1,$2,'live','800',$3)",[r,lease,value]);
 assert.equal((await source()).can_switch_provider,false);
 await mark(true);assert.equal((await source()).can_switch_provider,true);
 await mark(false);assert.equal((await source()).can_switch_provider,false);
 await mark(true);
 await mob([r,owner,lease,'lemon_squeezy','live','800','google_play','live']);
 assert.equal(await one('select lemon_subscription_id from v2_restaurants where id=$1',[r]),null);
 assert.equal(await one("select lemon_identifiers->>'customer_id' from v2_billing_source_history where external_subscription_id='800'"),'8');
 await assert.rejects(run("update v2_payment_accounts set provider='lemon_squeezy',external_subscription_id='800' where restaurant_id=$1",[r]),/BILLING_SOURCE_RETIRED/);
 assert.equal((await source()).previous_provider,'lemon_squeezy');
 // A previously unbound retired checkout gets its first invoice late. Its new unique ID
 // does not let a pre-upgrade Lemon worker cross the cutoff date of the old attempt.
 const stale=await one('select id from v2_lemon_checkouts limit 1');
 const lemonApply=(attempt,id)=>val("v2_lemon_apply('evt',now(),$1,$2,'store','offer','customer',$3,'order','active',now(),false,null)",[attempt,lease,id]);
 await assert.rejects(lemonApply(stale,'899'),/BILLING_SOURCE_RETIRED/);
 const later=await one('insert into v2_lemon_checkouts(restaurant_id) values($1) returning id',[r]);
 await assert.rejects(lemonApply(later,'800'),/BILLING_SOURCE_RETIRED/);
 assert.equal(await lemonApply(later,'899'),true);
 // The sole exception for a test environment is a verified terminal Google predecessor.
 await run("insert into v2_billing_state values($1,$2,now()+interval '1 hour',null)",[other,lease]);
 await run("insert into v2_payment_accounts(restaurant_id,owner_id,provider,mode,external_subscription_id) values($1,$2,'google_play','test','testpast')",[other,otherOwner]);
 await val("set_config('test.uid',$1,false)",[otherOwner]);
 const legacy=[other,otherOwner,lease,'google_play','test','testpast','google_play','live'];
 await assert.rejects(mob(legacy),/BILLING_SOURCE_NOT_ENDED/);
 await run("insert into v2_store_purchases values('google_play','test','testpast',$1,'token','sku',true,now()-interval '3 months',now())",[other]);
 assert.equal((await val('v2_billing_source($1)',[other])).can_switch_provider,true);
 assert.ok((await mob(legacy)).switchStartedAt);
 assert.equal(await val('v2_billing_can_write_single($1)',[other]),true); // no real purchase to replace trial
 assert.equal(await one("select mode from v2_payment_accounts where restaurant_id=$1",[other]),'live');
});
