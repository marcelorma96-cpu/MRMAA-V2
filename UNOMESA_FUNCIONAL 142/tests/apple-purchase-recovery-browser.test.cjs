const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const appRoot = path.resolve(__dirname, '..');
const receipt = '100000000000081';

async function buildFixture(fullBilling=false, publicLemonMode='live') {
  const boundary = {
    '@/lib/supabase': 'export const supabase = {rpc:(...args)=>window.qa.rpc(...args), auth:{getSession:async()=>window.qa.readSession ? window.qa.readSession() : ({data:{session:window.qa.session}})}};',
    './app-preferences': "export const useAppPreferences = () => ({language:window.qa.language||'en',t:value=>value}); export const confirmApp=()=>true;",
  };
  if(fullBilling) boundary['@/lib/billing-navigation'] = "export const BILLING_RETURN_EVENT='unomesa:billing-return', BILLING_RETURN_CHANNEL='billing-return', reserveBillingWindow=()=>null, openBilling=async()=> 'tab';";
  const {outputFiles} = await require('esbuild').build({
    stdin:{contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      ${fullBilling?"import {BillingPanel} from '@/components/billing-panel';":"import {BillingRouter} from '@/components/store-billing-panel';"}
      const root = createRoot(document.getElementById('app'));
      window.qa.open = (restaurantId) => root.render(${fullBilling?'<BillingPanel restaurantId={restaurantId}/>':'<BillingRouter restaurantId={restaurantId} Lemon={()=>null}/>'});
      window.qa.hide = () => root.render(null);
      window.qa.open(window.qa.restaurant);
    `,resolveDir:appRoot,loader:'tsx'},
    absWorkingDir:appRoot, bundle:true, write:false, outfile:'billing-fixture.js', platform:'browser', jsx:'automatic',
    define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_MRMAA_PUBLIC_SIGNUP':'"true"','process.env.NEXT_PUBLIC_LEMON_SQUEEZY_MODE':publicLemonMode===null?'undefined':JSON.stringify(publicLemonMode)},
    plugins:[{name:'isolated-fixture',setup(build){
      build.onResolve({filter:/./},args => {
        if (Object.hasOwn(boundary,args.path)) return {path:args.path,namespace:'fixture'};
      });
      build.onLoad({filter:/./,namespace:'fixture'},args=>({contents:boundary[args.path]}));
    }}],
  });
  return outputFiles.find(file=>file.path.endsWith('.js')).text;
}

// StoreKit and HTTP use synthetic fixtures. All buttons, billing state and bridge correlation run in Chromium.
function installBoundaries({mode, device='apple', failures, restoreFails, finishFails, foreign, malformed, extraOld, requireSync, otherRestoredReceipt, initialCurrent, receipt, chain, language}) {
  const restaurant = '11111111-1111-4111-8111-111111111111';
  const accountToken = '22222222-2222-4222-8222-222222222222';
  const attempt = '33333333-3333-4333-8333-333333333333';
  const user = {id:'44444444-4444-4444-8444-444444444444'};
  const tokenFor=(login,revision)=>'fixture.'+btoa(JSON.stringify({session_id:login,revision}))+'.synthetic';
  const session = {user,access_token:tokenFor('original',1)};
  const trial = {
    billing_root_id:restaurant,is_owner:true,trial_exempt:false,can_write:true,plan_code:'advanced',
    branch_capacity:1,billing_cycle:'month',subscription_status:'trialing',
    trial_ends_at:'2099-03-01T00:00:00Z',billing_current_period_end:null,
  };
  const previous=window.sessionStorage.getItem('fixture-next-page-failures');
  const qa = window.qa = {mode, tokenFor, finishFails, chain, language, otherRestoredReceipt, failures:previous===null?failures:Number(previous), restoreFails, foreign, current:initialCurrent?receipt:null, calls:[], session, restaurant,
    rpc(name,args){
      if(this.handoff){
        if(name==='v2_account_billing')return {data:{...trial,can_write:false,subscription_status:'cancelled',billing_current_period_end:'2000-01-01'}};
        const held=this.handoff==='held';
        const sandboxHistory=this.handoff==='web-with-sandbox';
        const currentStore=device||'apple';
        const provider=sandboxHistory?'lemon_squeezy':this.handoff==='previous'?currentStore:'apple';
        return {data:{provider,management_provider:provider,mode:sandboxHistory?'live':mode,has_subscription:sandboxHistory||this.handoff==='previous',
          has_apple_sandbox_purchase:sandboxHistory,source_ended:!held,
          previous_provider:this.handoff==='previous'?null:'lemon_squeezy',can_switch_provider:!held,can_checkout:true,
          resume_checkout:held&&!this.paymentPending,checkout_pending:held,payment_pending:!!this.paymentPending}};
      }
      if(this.canonicalPaid){
        return {data:name==='v2_account_billing'?{...trial,billing_root_id:args.p_restaurant,plan_code:'basic',subscription_status:'active',billing_current_period_end:'2099-06-01'}:{provider:this.paidProvider||'apple',mode:'live',has_subscription:true,can_checkout:false}};
      }
      const canRetry=this.firstState==='armed'&&this.firstRetryAt<=Date.now();
      return {data:name==='v2_account_billing'?{...trial,billing_root_id:args.p_restaurant}:{provider:null,mode:null,can_checkout:true,first_apple_state:canRetry?null:this.firstState,
        first_apple_retry_at:!canRetry&&this.firstRetryAt?new Date(this.firstRetryAt).toISOString():null}};
    },
  };
  if(sessionStorage.getItem('fixture-terminal-after-reload'))qa.expiredTest={};
  if(sessionStorage.getItem('fixture-current-after-lemon')){qa.handoff='web-with-sandbox';qa.current=receipt;}
  qa.purchasedEvents=[];
  window.addEventListener('unomesa:subscription-purchased',event=>qa.purchasedEvents.push(event.detail));
  const productId = device==='apple'?'com.unomesa.intermediate.month':'unomesa_intermediate';
  const proof = () => ({verified:true, provider:device, mode, originalTransactionId:receipt, productId,
    purchasedAt:qa.purchasedAt ?? Date.now(),
    ...(mode==='test' ? qa.accessPending ? {sandboxAccessPending:true,sandboxAccessReason:qa.sandboxAccessReason,sandboxAccessDiagnostic:qa.sandboxAccessDiagnostic} : {sandboxAccessUntil:qa.proofEnds || '2099-01-01T00:00:00Z'} : {}),
    plan:'intermediate', cycle:qa.proofCycle || 'month', branches:1, cancel_at_period_end:!!qa.renewOff, can_checkout:false,
    scheduledProductId:qa.scheduledProductId,
    status:'active',ends_at:qa.proofEnds || '2099-01-01T00:00:00Z'});
  window.__unomesaStoreBilling=device;
  window.__unomesaAppleCurrentPurchase=1;
  window.webkit={messageHandlers:{unomesa:{postMessage(request){
    qa.calls.push({source:'native', ...request});
    let result={};
    switch(request.action) {
      case 'sandboxEvidence':
        if(qa.activeChange && request.reference===qa.activeChange.reference)result={deviceProof:'changed-period-device-jws'};
        else result=qa.deviceProof && request.reference===receipt ? {deviceProof:qa.deviceProof} : {};
        break;
      case 'catalog': result={products:request.products.map(p=>({...p,price:'$45.00'}))};break;
      case 'current': if (qa.current && request.accountToken===accountToken) result={reference:qa.current,unfinished:true};break;
      case 'manage':
        if(qa.manageFails)result={error:'Apple sheet unavailable',errorCode:'STORE_ITEM_UNAVAILABLE'};
        else if(qa.changeOnDismiss){
          qa.activeChange=qa.changeOnDismiss;
          qa.current=qa.changeOnDismiss.localLag?receipt:qa.changeOnDismiss.reference;
        }else if(qa.selectInApple){qa.scheduledProductId=qa.selectInApple;qa.renewOff=false;}
        break;
      case 'purchase': if(qa.currentAfterSheet)qa.current=qa.currentAfterSheet;
        result=qa.sheetOutcome?{[qa.sheetOutcome]:true,...(qa.pendingReference?{pendingReference:qa.pendingReference}:{})}:qa.purchaseError?{error:'Native checkout failed',errorCode:qa.purchaseError}:qa.existingOwned?{existingOwned:true,purchases:[{reference:receipt}]}:{purchases:[{reference:qa.newPurchase || receipt}]};break;
      case 'finish': if(qa.finishFails) result={error:'Acknowledgement interrupted',errorCode:'STORE_TIMEOUT'};break;
      case 'restore':
        if(!qa.restoreFails)qa.synced=true;
        if(qa.currentAfterRestore)qa.current=qa.currentAfterRestore;
        result=qa.restoreFails ? {error:'Store sync unavailable',errorCode:'STORE_OPERATION_FAILED'}
          : {purchases:qa.emptyRestore?[]:qa.restoreList || (qa.otherRestoredReceipt?[{reference:'100000000000090'}]:extraOld?[{reference:receipt},{reference:'100000000000079'}]:[{reference:receipt}])};break;
    }
    const respond=()=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent('unomesa:store-result',{detail:{...result,requestId:request.requestId}})));
    if(request.action==='manage' && qa.holdManage)qa.closeManagement=respond;
    else if(request.action==='purchase' && qa.holdPurchase)qa.completeSheet=respond;
    else respond();
  }}}};
  window.fetch=async(url,options)=>{
    if(url==='/api/billing/refresh'&&qa.handoff)return {ok:true,json:async()=>({verified:false,reason:qa.paymentPending?'payment_pending':'checkout_unverified'})};
    if (url!=='/api/billing/store') throw new Error('Unexpected request '+url);
    const body=JSON.parse(options.body);qa.calls.push({source:'server',auth:options.headers.Authorization,...body});
    if(body.action==='status' && sessionStorage.getItem('fixture-hold-current-status')) {
      await new Promise(resolve=>{qa.releaseCurrentStatus=resolve;});
    }
    let payload,status=200;
    switch(body.action){
      case 'identity': payload={accountToken};break;
      case 'arm_first_apple':qa.firstState='armed';payload={changed:true};break;
      case 'pending_first_apple':qa.firstState='pending';payload={changed:true};break;
      case 'cancel_first_apple':qa.firstState=null;payload={changed:true};break;
      case 'prepare': payload={accountToken,attempt,productId,...(qa.firstGuard?{firstAppleSheet:true}:{}),checkoutStartedAt:Date.now(),checkoutOwnerId:user.id,...(qa.appleBoundOriginals?{appleBoundOriginals:qa.appleBoundOriginals}:{}),...(qa.handoff?{switchStartedAt:'2026-12-01T11:12:30Z',resumed:qa.handoff==='held'}:{})};break;
      case 'arm_handoff': payload={armed:true};break;
      case 'pending_handoff': payload=qa.pendingReference && qa.pendingReference===body.reference?{...proof(),pending:false}:{pending:true};break;
      case 'release_handoff':
        if(qa.handoff==='previous')qa.handoff='released';
        payload={released:true};break;
      case 'inspect_handoff':
        payload={accountToken,challenge:'fixture-restore-snapshot'};break;
      case 'abandon_handoff':
        if(qa.staleChallenge || !body.confirmedNoPayment || body.challenge!=='fixture-restore-snapshot' || (body.evidence==='store_restore'?!qa.synced:body.evidence!=='owner_checked_history'||!body.confirmedHistoryChecked)){status=409;payload={code:'STORE_BUSY'};}
        else{qa.handoff='released';payload={released:true};}
        break;
      case 'release_intent':payload={released:true};break;
      case 'status':
      case 'verify':
        if(body.action==='status' && qa.historicalProof && body.historicalAttempt===attempt){
          payload={verified:false,reason:'unrelated_ended_sandbox_history',priorToCheckout:qa.historicalProof==='predates'};break;
        }
        if(qa.enableGrantAfterVerify && body.action==='status' && body.deviceProof==='delayed-device-jws'){
          qa.accessPending=false;
        }
        if(qa.activeChange && [receipt,qa.activeChange.reference].includes(body.reference)){
          payload={...proof(),plan:'advanced',productId:'com.unomesa.advanced.month'};
          if(mode==='test' && body.deviceProof!=='changed-period-device-jws'){
            delete payload.sandboxAccessUntil;
            payload.sandboxAccessPending=true;
            if(body.reference!==qa.activeChange.reference)payload.sandboxCurrentTransactionId=qa.activeChange.reference;
          }
          break;
        }
        if(qa.otherRestoredReceipt&&body.reference==='100000000000090'){payload={...proof(),originalTransactionId:'100000000000090',productId:'com.unomesa.basic.month',plan:'basic'};break;}
        if(body.reference==='100000000000079'&&extraOld){status=503;payload={code:'STORE_UNAVAILABLE'};break;}
        if(qa.scopedOwnReference && body.reference===qa.scopedOwnReference){
          payload={...proof(),...qa.scopedOwnProof};
          if(qa.switchLoginOnVerify && body.action==='verify')qa.session={...qa.session,access_token:tokenFor('different-login',1)};
          break;
        }
        if(qa.newPurchase && body.reference===qa.newPurchase){payload=proof();break;}
        if(body.reference!==receipt) throw new Error('Unexpected purchase reference');
        if(qa.unrelatedEnded && !body.attempt){payload={verified:false,reason:'unrelated_ended_sandbox_history'};break;}
        if(qa.foreignEnded && !body.attempt){payload={verified:false,reason:'expired_foreign_sandbox_history'};}
        else if(qa.verifyNeedsRestore || (qa.expiredAttempt && body.attempt) || (qa.staleAttempt && qa.synced && body.attempt)){status=409;payload={code:'STORE_NEEDS_RESTORE'};}
        else if(qa.expiredTest){
          payload={verified:false,reason:'expired_sandbox_transaction',mode:'test',finishReference:receipt,...qa.expiredTest};
        }else if(qa.chain){status=409;payload={code:'STORE_ACCOUNT_MISMATCH',error:qa.chain};}
        else if(qa.terminal&&!body.attempt)payload={verified:false,reason:'expired_before_binding'};
        else if(qa.network){status=503;payload={code:'STORE_UNAVAILABLE'};}
        else if(qa.sandboxEnded)payload={...proof(),status:'cancelled',can_checkout:true,ends_at:qa.sandboxEnded==='revoked'?'2099-02-01':'2000-01-01'};
        else if(qa.noFinish)payload={...proof(),finishSubmittedTransaction:false};
        else if(qa.foreign){status=409;payload={code:'STORE_ACCOUNT_MISMATCH',error:'UM-AP-TOKEN'};}
        else if(requireSync&&!qa.synced){status=503;payload={code:'STORE_UNAVAILABLE'};}
        else if(qa.failures-->0){status=503;payload={code:qa.lookupMissing?'STORE_APPLE_LOOKUP':'STORE_APPLE_SYNC_PENDING'};}
        else if(malformed) payload={...proof(),plan:undefined,status:'active'};
        else payload=proof();
        break;
      default: throw new Error('Unexpected action '+body.action);
    }
    return {ok:status===200,status,json:async()=>payload};
  };
}

test('Apple purchase recovery through visible billing controls', {timeout:120_000}, async t => {
  if (process.env.UNOMESA_RUN_BROWSER_TESTS !== '1') return t.skip('Enable the opt-in browser suite');
  const playwright = require('playwright');
  const executablePath = process.env.UNOMESA_BROWSER_EXECUTABLE || playwright.chromium.executablePath();
  if (!fs.existsSync(executablePath)) return t.skip('Chromium is unavailable');
  const js=await buildFixture();
  const browser=await playwright.chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());

  async function withPanel(options, callback, time) {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
    page.setDefaultTimeout(6000);
    if(time) await page.clock.install({time});
    const errors=[];page.on('pageerror',err=>errors.push(err.message));
    try{
      await page.addInitScript(installBoundaries,{mode:'test',failures:0,restoreFails:false,foreign:false,receipt,...options});
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if (url.host!=='localhost') return route.abort();
        if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:js});
        return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="app"></div><script src="/app.js"></script>'});
      });
      await page.goto('http://localhost/mobile');
      await page.getByText(options.language==='es'?'Prueba gratuita':'Free trial',{exact:true}).waitFor();
      await callback(page);
      assert.deepEqual(errors,[]);
    }catch(error){
      throw new Error('DOM: '+(await page.locator('body').innerText()).slice(0,1000)+'; browser errors: '+JSON.stringify(errors),{cause:error});
    }finally{await page.close();}
  }

  const subscribe=page=>page.locator('article').filter({has:page.getByRole('heading',{name:'Intermediate'})}).getByRole('button');
  const calls=(page,action)=>page.evaluate(action=>window.qa.calls.filter(c=>c.action===action),action);
  const purchasedEvents=page=>page.evaluate(()=>window.qa.purchasedEvents);
  async function purchaseHelp(page, action='Restore purchases'){
    const disclosure=page.locator('details').filter({has:page.getByText(/^(Help with a purchase|Ayuda con una compra)$/)});
    if(await disclosure.getAttribute('open')===null)await disclosure.locator('summary').click();
    await disclosure.getByRole('button',{name:action,exact:true}).click();
  }
  const billingSettled=page=>page.waitForFunction(()=>!document.querySelector('section[aria-busy="true"]'));
  async function expectActive(page){
    await page.getByText('Active',{exact:true}).waitFor({timeout:15_000});
    assert.equal(await page.getByText('Free trial',{exact:true}).count(),0);
    assert.equal(await page.getByText(/days? left in your free trial/).count(),0);
    assert.equal(await page.getByText('Intermediate',{exact:true}).count(),2);
    assert.equal(await subscribe(page).isDisabled(),true);
    assert.equal(await page.getByRole('alert').count(),0);
  }

  async function setHandoff(page,phase,extras={}){
    await page.evaluate(({phase,extras})=>{Object.assign(window.qa,{handoff:phase,emptyRestore:true,...extras});window.dispatchEvent(new Event('focus'));},{phase,extras});
    await page.getByText(phase==='held'?(extras.paymentPending?'Payment pending':'Unconfirmed purchase'):'Subscription ended',{exact:true}).waitFor();
  }
  await t.test('Apple purchase help stays closed and a delayed signed approval opens the restaurant automatically',async()=>{
    await withPanel({},async page=>{
      assert.equal(await page.getByRole('button',{name:'Restore purchases'}).count(),0);
      await page.getByText('Help with a purchase',{exact:true}).waitFor();
      await page.evaluate(()=>Object.assign(window.qa,{firstGuard:true,sheetOutcome:'pending'}));
      await subscribe(page).click();
      await page.getByText(/We’ll activate the plan once Apple approves/).waitFor();
      await billingSettled(page);
      await page.getByRole('button',{name:'Check purchase',exact:true}).click();
      await billingSettled(page);
      assert.equal((await calls(page,'restore')).length,0);
      await page.evaluate(reference=>{
        window.qa.current=reference;
        window.dispatchEvent(new Event('unomesa:store-updated'));
      },receipt);
      await expectActive(page);
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'restore')).length,0);
    });
  });
  for(const code of ['STORE_APPLE_PURCHASE_NOT_ALLOWED','STORE_APPLE_LOCAL_TEST','STORE_APPLE_NETWORK'])await t.test('an Apple sheet error preserves only unresolved payment attempts: '+code,async()=>{
    await withPanel({},async page=>{
      await page.evaluate(code=>Object.assign(window.qa,{firstGuard:true,purchaseError:code}),code);
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'cancel_first_apple')).length,code==='STORE_APPLE_NETWORK'?0:1);
      assert.equal((await calls(page,'restore')).length,0);
      assert.equal((await purchasedEvents(page)).length,0);
    });
  });
  for(const device of ['apple','google_play'])await t.test('the in-app cancellation button opens only the original store: '+device,async()=>{
    await withPanel({device},async page=>{
      await page.evaluate(device=>{
        Object.assign(window.qa,{canonicalPaid:true,paidProvider:device});
        window.dispatchEvent(new Event('focus'));
      },device);
      await page.getByRole('button',{name:'Change plan',exact:true}).waitFor();
      await page.getByRole('button',{name:'Cancel subscription',exact:true}).click();
      await page.waitForFunction(()=>window.qa.calls.some(call=>call.action==='manage'&&call.source==='native'));
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'restore')).length,0);
    });
  });
  await t.test('a foreground read failure while the Apple sheet is open cannot lose its verified purchase',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.qa.holdPurchase=true;});
      await subscribe(page).click();
      await page.waitForFunction(()=>!!window.qa.completeSheet);
      await page.evaluate(async()=>{
        const original=window.qa.rpc;
        window.qa.rpc=()=>({error:{message:'offline during foregrounding'}});
        window.dispatchEvent(new Event('focus'));
        await new Promise(resolve=>setTimeout(resolve,80));
        window.qa.rpc=original;
        window.qa.completeSheet();
      });
      await expectActive(page);
      assert.equal((await purchasedEvents(page)).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });

  await t.test('an unresponsive session lookup shows purchase progress, times out, and can be retried',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.qa.readSession=()=>new Promise(()=>{});});
      await subscribe(page).click();
      await page.getByRole('button',{name:'Processing…',exact:true}).waitFor();
      await page.clock.fastForward(31_000);
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'purchase')).length,0);
      await page.evaluate(()=>{delete window.qa.readSession;});
      await subscribe(page).click();
      await expectActive(page);
    },new Date('2026-12-02T12:00:00Z'));
  });

  await t.test('an unresponsive billing account read offers a retry without ever authorizing a plan',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{
        const original=window.qa.rpc;
        window.qa.rpc=()=>new Promise(()=>{});
        window.qa.unstall=()=>{window.qa.rpc=original;};
        window.qa.open('55555555-5555-4555-8555-555555555555');
      });
      await page.getByText('Loading subscription…',{exact:true}).waitFor();
      await page.clock.fastForward(31_000);
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'purchase')).length,0);
      await page.evaluate(()=>window.qa.unstall());
      await page.getByRole('button',{name:'Retry',exact:true}).click();
      await subscribe(page).waitFor();
    },new Date('2026-12-02T12:00:00Z'));
  });

  for(const language of ['en','es']) await t.test(language+' verified Sandbox purchase with a pending access grant retries the same receipt and enters once',async()=>{
    await withPanel({language},async page=>{
      await page.evaluate(()=>{window.qa.accessPending=true;});
      await subscribe(page).click();
      await page.getByText(language==='en'?/Apple confirmed your purchase. Access is still pending/:/Apple confirmó tu compra. El acceso sigue pendiente/).waitFor();
      assert.equal((await purchasedEvents(page)).length,0);
      await billingSettled(page);
      const retry=page.getByRole('button',{name:language==='en'?'Retry access':'Reintentar acceso'});
      assert.equal(await retry.count(),1);
      await page.evaluate(()=>{window.qa.accessPending=false;});
      await retry.click();
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      await billingSettled(page);
      assert.equal(await retry.count(),0);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
    });
  });
  await t.test('an approved purchase opens when the session grant arrives on a later status read',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>Object.assign(window.qa,{enableGrantAfterVerify:true,accessPending:true,deviceProof:'delayed-device-jws'}));
      await page.evaluate(()=>{window.__unomesaAppleDeviceProof=1;});
      await subscribe(page).click();
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      await billingSettled(page);
      assert.equal((await calls(page,'prepare')).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'verify')).length,1);
      assert.ok((await calls(page,'status')).some(call=>call.reference===receipt));
      assert.equal((await calls(page,'finish')).length,1);
    });
  });
  await t.test('current TestFlight passes this device receipt only to verify and status, including temporary recovery',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.__unomesaAppleDeviceProof=1;window.qa.accessPending=true;window.qa.sandboxAccessReason='device_update';});
      await subscribe(page).click();
      await page.getByText(/Apple confirmed your purchase. Access is still pending/).waitFor();
      await billingSettled(page);
      assert.equal((await purchasedEvents(page)).length,0);
      assert.equal(await page.getByText(/Update UnoMesa in TestFlight/).count(),0);
      assert.equal((await calls(page,'finish')).length,0,'Keep the receipt until the verified device grant is available');
      await page.evaluate(()=>{window.qa.accessPending=false;window.qa.deviceProof='synthetic-storekit-jws';});
      await page.getByRole('button',{name:'Retry access'}).click();
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      await billingSettled(page);
      assert.deepEqual((await calls(page,'finish')).map(item=>item.reference),[receipt]);
      await page.evaluate(reference=>{window.qa.current=reference;},receipt);
      await page.getByRole('button',{name:'Refresh status'}).click();
      await billingSettled(page);
      assert.ok((await calls(page,'verify')).some(call=>call.reference===receipt && call.deviceProof==='synthetic-storekit-jws'));
      assert.ok((await calls(page,'status')).some(call=>call.reference===receipt && call.deviceProof==='synthetic-storekit-jws'));
      assert.ok((await calls(page,'prepare')).every(call=>!call.deviceProof));
      assert.ok((await calls(page,'purchase')).every(call=>!call.deviceProof));
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  for(const language of ['en','es']) await t.test(language+' previous native build reports the verified purchase and requires an update for operational access',async()=>{
    await withPanel({language},async page=>{
      await page.evaluate(()=>{window.qa.accessPending=true;window.qa.sandboxAccessReason='device_update';});
      await subscribe(page).click();
      await page.getByText(language==='en'?/Update UnoMesa in TestFlight and reopen/:/Actualiza UnoMesa en TestFlight y vuelve a abrir/).waitFor();
      await billingSettled(page);
      assert.equal((await purchasedEvents(page)).length,0);
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  for(const language of ['en','es']) await t.test(language+' missing access setup reports a public support code and retries the same verified purchase',async()=>{
    await withPanel({language},async page=>{
      await page.evaluate(()=>{
        Object.assign(window.qa,{accessPending:true,sandboxAccessReason:'access_setup',sandboxAccessDiagnostic:'UM-AP-SESSION-SETUP'});
      });
      await subscribe(page).click();
      await page.getByText(/UM-AP-SESSION-SETUP/).waitFor();
      await billingSettled(page);
      assert.equal((await purchasedEvents(page)).length,0);
      await page.evaluate(()=>{window.qa.accessPending=false;});
      await page.getByRole('button',{name:language==='en'?'Retry access':'Reintentar acceso'}).click();
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      assert.equal((await calls(page,'prepare')).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  await t.test('passive status requests one application-access reread for the same authorized Sandbox period', async()=>{
    await withPanel({},async page=>{
      await page.clock.install();
      await page.clock.fastForward('00:16');
      await page.evaluate(reference=>{
        window.qa.accessReads=0;
        window.addEventListener('mrmaa:billing-updated',()=>window.qa.accessReads++);
        window.qa.current=reference;
        window.dispatchEvent(new Event('focus'));
      },receipt);
      await page.getByText('Active',{exact:true}).waitFor();
      await page.waitForFunction(()=>window.qa.accessReads===1);
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await billingSettled(page);
      assert.equal(await page.evaluate(()=>window.qa.accessReads),1);
      assert.equal((await purchasedEvents(page)).length,0);
    });
  });
  for(const [device,mode] of [['apple','test'],['apple','live'],['google_play','live']]){
    await t.test(device+' '+mode+' publishes exactly one restaurant-scoped navigation event after a new approved checkout',async()=>{
      await withPanel({device,mode},async page=>{
        await subscribe(page).click();
        await page.waitForFunction(()=>window.qa.purchasedEvents.length>0);
        await billingSettled(page);
        const scope=await page.evaluate(()=>({restaurantId:window.qa.restaurant,ownerId:window.qa.session.user.id}));
        assert.deepEqual(await purchasedEvents(page),[{...scope,provider:device,mode}]);
        if(device==='apple'){
          await page.evaluate(reference=>{window.qa.current=reference;},receipt);
          await page.getByRole('button',{name:'Change in App Store'}).first().click();
          await page.waitForFunction(()=>window.qa.calls.some(c=>c.action==='status'));
          await billingSettled(page);
          assert.equal((await purchasedEvents(page)).length,1,'Apple management and its refresh cannot reopen the restaurant');
        }
      });
    });
  }
  for(const outcome of ['cancelled','pending','old receipt','passive lookup']){
    await t.test(outcome+' does not close the open billing screen',async()=>{
      await withPanel({},async page=>{
        if(outcome==='passive lookup'){
          await page.evaluate(reference=>{window.qa.current=reference;window.dispatchEvent(new Event('unomesa:store-updated'));},receipt);
          await expectActive(page);
        }else{
          await page.evaluate(outcome=>{if(outcome==='old receipt')window.qa.purchasedAt=Date.now()-86400000;else window.qa.sheetOutcome=outcome;},outcome);
          await subscribe(page).click();
          if(outcome==='old receipt')await expectActive(page);
          else await page.getByText(outcome==='pending'?/Awaiting approval or payment/:/Purchase cancelled/).waitFor();
        }
        await billingSettled(page);
        assert.deepEqual(await purchasedEvents(page),[]);
      });
    });
  }
  for(const [mode,pending,open] of [['test',false,true],['test',true,false],['live',false,true]]){
    await t.test('explicit restore enters the restaurant only with verified access, '+mode+' pending='+pending,async()=>{
      await withPanel({mode},async page=>{
        await page.evaluate(pending=>{window.qa.accessPending=pending;},pending);
        await purchaseHelp(page);
        await billingSettled(page);
        assert.equal((await purchasedEvents(page)).length,Number(open));
        assert.equal((await calls(page,'purchase')).length,0);
      });
    });
  }
  await t.test('ended history from a different restaurant leaves checkout available and cannot settle or finish a payment',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(receipt=>{
        window.__unomesaApplePurchasePreflight=1;
        Object.assign(window.qa,{foreignEnded:true,current:receipt,newPurchase:'100000000000094'});
        window.dispatchEvent(new Event('unomesa:store-updated'));
      },receipt);
      await page.waitForFunction(()=>window.qa.calls.some(c=>c.action==='status'));
      await purchaseHelp(page);
      await page.getByText(/Apple found no purchases for this restaurant/).waitFor();
      await billingSettled(page);
      assert.equal((await purchasedEvents(page)).length,0);
      assert.equal((await calls(page,'finish')).length,0);
      await subscribe(page).click();
      await expectActive(page);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000094']);
      assert.equal((await purchasedEvents(page)).length,1);
    });
  });
  await t.test('expired unrelated history during a held Apple checkout cannot waive confirmation of a different payment',async()=>{
    await withPanel({},async page=>{
      await setHandoff(page,'held',{foreignEnded:true,current:receipt,emptyRestore:false,newPurchase:'100000000000094'});
      await purchaseHelp(page);
      await page.getByText(/Apple found no purchases for this restaurant/).waitFor();
      assert.equal(await page.getByRole('button',{name:'Discard unpaid checkout'}).count(),0);
      assert.equal((await calls(page,'abandon_handoff')).length,0);
      assert.equal((await calls(page,'finish')).length,0);
      await subscribe(page).click();
      await expectActive(page);
      assert.equal((await calls(page,'arm_handoff')).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000094']);
    });
  });
  for(const cycle of ['month','year']){
    await t.test('Play settles a pending native reply for the selected monthly base plan only, received '+cycle,async()=>{
      await withPanel({device:'google_play',mode:'live'},async page=>{
        await setHandoff(page,'previous',{sheetOutcome:'pending',pendingReference:'current-play-receipt',proofCycle:cycle});
        await subscribe(page).click();
        await page.getByText(cycle==='month'?/Purchase verified/:/Purchase verified|Status verified/).waitFor();
        await billingSettled(page);
        assert.equal((await calls(page,'pending_handoff'))[0].reference,'current-play-receipt');
        assert.equal((await purchasedEvents(page)).length,cycle==='month'?1:0);
      });
    });
  }
  await t.test('Apple rejection before presenting a new sheet releases only its exact handoff; interrupted purchase preserves it',async()=>{
    for(const [code,release] of [['STORE_NEEDS_RESTORE',true],['STORE_ITEM_UNAVAILABLE',true],['STORE_BUSY',true],['STORE_TIMEOUT',false],['STORE_VERIFICATION',false],['STORE_OPERATION_FAILED',false]]){
      await withPanel({},async page=>{
        await setHandoff(page,'previous',{purchaseError:code});
        await subscribe(page).click();
        await page.getByRole('alert').waitFor();
        const sent=await calls(page,'release_handoff');
        assert.equal(sent.length,Number(release));
        if(release){
          const arm=(await calls(page,'arm_handoff'))[0];
          assert.equal(sent[0].switchStartedAt,arm.switchStartedAt);assert.equal(sent[0].attempt,arm.attempt);
          if(code==='STORE_NEEDS_RESTORE')await page.getByText(/Apple did not open the payment sheet/).waitFor();
          assert.equal(await subscribe(page).isEnabled(),true);
        }
        assert.equal((await calls(page,'abandon_handoff')).length,0);
      });
    }
  });
  await t.test('group-aware Apple checkout shows the precise pre-sheet reason with a safe next action',async()=>{
    const cases=[
      ['STORE_APPLE_GROUP_CONFLICT_TEST','en',/This Apple test account has an active/,true],
      ['STORE_APPLE_GROUP_CONFLICT_LIVE','en',/This Apple account has an active/,false],
      ['STORE_APPLE_GROUP_UNKNOWN','en',/could not verify the status or restaurant/,false],
      ['STORE_APPLE_BILLING_RETRY','en',/retrying payment/,false],
      ['STORE_APPLE_GROUP_CONFLICT_TEST','es',/La cuenta de prueba de Apple tiene/,true],
    ];
    for(const [code,language,message,sandboxHelp] of cases){
      await withPanel({language},async page=>{
        await page.evaluate(()=>{window.__unomesaApplePurchasePreflight=1;});
        // The screen starts with the restaurant's previous paid Lemon contract.
        await page.evaluate(({code})=>{Object.assign(window.qa,{handoff:'previous',purchaseError:code});window.dispatchEvent(new Event('focus'));},{code});
        await page.getByText(language==='es'?'Suscripción finalizada':'Subscription ended',{exact:true}).waitFor();
        await page.getByRole('button',{name:language==='es'?'Suscribirse':'Subscribe',exact:true}).first().click();
        await page.getByRole('alert').filter({hasText:message}).waitFor();
        assert.equal((await calls(page,'purchase'))[0].recoverAppleOwned,true);
        const [armed]=await calls(page,'arm_handoff'), [released]=await calls(page,'release_handoff');
        assert.equal(released.attempt,armed.attempt);assert.equal(released.switchStartedAt,armed.switchStartedAt);
        assert.equal((await calls(page,'restore')).length,0);
        const guide=page.getByText(language==='es'?'Comprobar qué cuenta usa TestFlight':'Check the Apple account used by TestFlight',{exact:true});
        assert.equal(await guide.count(),Number(sandboxHelp));
        if(sandboxHelp){
          if(language==='en'){
            await page.getByRole('button',{name:'View Apple subscriptions'}).click();
            await billingSettled(page);
            assert.equal((await calls(page,'manage')).length,1);
            assert.equal((await calls(page,'purchase')).length,1);
            assert.deepEqual(await purchasedEvents(page),[]);
            return;
          }
          await page.evaluate(()=>{window.qa.manageFails=true;});
          await page.getByRole('button',{name:language==='es'?'Ver suscripciones de Apple':'View Apple subscriptions'}).click();
          await page.getByRole('alert').filter({hasText:'Sandbox'}).waitFor();
          assert.equal((await calls(page,'manage')).length,1);
          assert.equal((await calls(page,'purchase')).length,1);
        }
      });
    }
  });
  await t.test('an already-owned Apple plan verifies its own receipt without opening a second sheet or restoring',async()=>{
    for(const earlierReceiptUnusable of [false,true]){
      await withPanel({},async page=>{
        await page.evaluate(()=>{window.__unomesaApplePurchasePreflight=1;});
        await setHandoff(page,'previous',{existingOwned:true,terminal:earlierReceiptUnusable,appleBoundOriginals:{test:'123'}});
        await subscribe(page).click();
        if(earlierReceiptUnusable){
          await page.getByRole('alert').filter({hasText:'Apple reports that this plan is already active'}).waitFor();
          assert.equal((await calls(page,'finish')).length,0);
        }else{
          await page.getByText(/Apple confirmed your current subscription/).waitFor();
          await page.getByText('Active',{exact:true}).waitFor();
        }
        const purchase=(await calls(page,'purchase'))[0];
        assert.equal((await calls(page,'prepare'))[0].appleOwnershipHints,true);
        assert.deepEqual(purchase.appleBoundOriginals,{test:'123'});
        assert.equal(purchase.recoverAppleOwned,true);
        const [status]=await calls(page,'status');assert.equal(status.reference,receipt);assert.equal(status.attempt,undefined);
        assert.equal((await calls(page,'verify')).length,0);assert.equal((await calls(page,'restore')).length,0);
        assert.equal((await calls(page,'release_handoff')).length,1);
        assert.equal((await purchasedEvents(page)).length,earlierReceiptUnusable?0:1);
      });
    }
  });
  await t.test('a restore-required server error after Apple returned a purchase never releases checkout',async()=>{
    await withPanel({},async page=>{
      await setHandoff(page,'previous',{verifyNeedsRestore:true});
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'verify')).length,1);
      assert.equal((await calls(page,'release_handoff')).length,0);
      assert.equal((await calls(page,'release_intent')).length,0);
      assert.equal((await calls(page,'finish')).length,0);
    });
  });
  await t.test('owner can discard an old Apple checkout after an expired web plan, store sync and explicit confirmation, then buy again',async()=>{
    await withPanel({},async page=>{
      await setHandoff(page,'held',{purchaseError:'STORE_NEEDS_RESTORE'});
      await page.getByRole('button',{name:'Refresh status'}).click();
      await page.getByText(/The store has not confirmed a purchase/).waitFor();
      assert.equal(await page.getByText(/Awaiting approval or payment/).count(),0);
      await subscribe(page).click();await page.getByText(/Apple did not open the payment sheet/).waitFor();
      const discard=page.getByRole('button',{name:'Discard unpaid checkout'});
      assert.equal(await discard.count(),0);
      await purchaseHelp(page);
      await discard.waitFor();assert.equal(await discard.isEnabled(),false);
      assert.equal((await calls(page,'abandon_handoff')).length,0);
      await page.getByRole('checkbox',{name:/on any device/}).check();
      await discard.click();
      await page.getByText('Subscription ended',{exact:true}).waitFor();
      assert.equal((await calls(page,'abandon_handoff')).length,1);
      assert.deepEqual((await calls(page,'abandon_handoff'))[0].references,[]);
      assert.equal((await calls(page,'abandon_handoff'))[0].confirmedNoPayment,true);
      assert.equal((await calls(page,'abandon_handoff'))[0].evidence,'store_restore');
      await page.evaluate(()=>{window.qa.purchaseError=null;});
      await subscribe(page).click();
      await expectActive(page);
    });
  });
  await t.test('failed sync, unknown receipts, pending payments and stale confirmations cannot discard a checkout',async()=>{
    for(const outcome of ['sync-error','verification-error','payment-pending','stale']){
      await withPanel({},async page=>{
        await setHandoff(page,'held',{emptyRestore:outcome!=='verification-error',network:outcome==='verification-error',
          restoreFails:outcome==='sync-error',paymentPending:outcome==='payment-pending',staleChallenge:outcome==='stale'});
        const discard=page.getByRole('button',{name:'Discard unpaid checkout'});
        await purchaseHelp(page);
        if(outcome==='stale'){
          await page.getByRole('checkbox').check();await discard.click();await page.getByRole('alert').waitFor();
          await page.getByText('Unconfirmed purchase',{exact:true}).waitFor();
        }else{
          if(outcome==='payment-pending')await page.getByText(/Apple found no purchases/).waitFor();
          else await page.getByRole('alert').waitFor();
          assert.equal(await discard.count(),0);
          if(outcome!=='sync-error')assert.equal(await page.getByRole('button',{name:/purchase history manually/}).count(),0);
          assert.equal((await calls(page,'abandon_handoff')).length,0);
        }
        assert.equal((await calls(page,'purchase')).length,0);
      });
    }
  });
  await t.test('owner can recover an unconfirmed Apple checkout after a password failure or from web/Android by checking Apple history explicitly',async()=>{
    for(const [device,language] of [['apple','en'],['google_play','es'],[null,'en']]){
      await withPanel({language},async page=>{
        await page.evaluate(device=>{window.qa.handoff='held';window.qa.restoreFails=true;window.__unomesaStoreBilling=device;window.dispatchEvent(new Event('focus'));},device);
        await page.getByText(language==='en'?'Unconfirmed purchase':'Compra sin confirmar',{exact:true}).waitFor();
        if(device==='apple'){
          await purchaseHelp(page);
          await page.getByRole('alert').waitFor();
        }
        await purchaseHelp(page,language==='en'?'Check my Apple purchase history manually':'Revisar mi historial de compras de Apple manualmente');
        const discard=page.getByRole('button',{name:language==='en'?'Discard unpaid checkout':'Descartar intento sin cobrar'});
        assert.equal(await discard.isEnabled(),false);
        const checks=page.getByRole('checkbox');await checks.nth(0).check();assert.equal(await discard.isEnabled(),false);
        await checks.nth(1).check();await discard.click();
        await page.getByText(language==='en'?'Subscription ended':'Suscripción finalizada',{exact:true}).waitFor();
        const body=(await calls(page,'abandon_handoff'))[0];
        assert.deepEqual([body.provider,body.evidence,body.confirmedNoPayment,body.confirmedHistoryChecked,body.references],
          ['apple','owner_checked_history',true,true,[]]);
        assert.equal((await calls(page,'restore')).length,device==='apple'?1:0);
        assert.equal((await calls(page,'purchase')).length,0);
        if(device==='apple')assert.equal(await subscribe(page).isEnabled(),true);
        else assert.equal(await subscribe(page).count(),0);
      });
    }
  });
  await t.test('a failed purchase keeps the same 10-day countdown through the exact trial expiry', async()=>{
    const tenDaysBeforeEnd=new Date(Date.parse('2099-03-01T00:00:00Z') - 10*86400000);
    await withPanel({chain:'UM-AP-CHAIN',language:'es'},async page=>{
      const count=page.getByText('Quedan 10 días de prueba gratuita',{exact:true});
      await count.waitFor();
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-CHAIN'}).waitFor();
      assert.equal(await count.isVisible(),true);
      await page.clock.fastForward(86400000);
      await page.getByText('Quedan 9 días de prueba gratuita',{exact:true}).waitFor();
      await page.clock.fastForward(8*86400000);
      await page.getByText('Queda 1 día de prueba gratuita',{exact:true}).waitFor();
      await page.clock.fastForward(86400000);
      await page.getByText('Inactiva',{exact:true}).waitFor();
      assert.equal(await page.getByText(/días? de prueba gratuita/).count(),0);
      assert.equal((await calls(page,'purchase')).length,1);
    },tenDaysBeforeEnd);
  });
  for (const mode of ['test','live']) await t.test(mode+' verified receipt replaces a stale trial snapshot',async()=>{
    await withPanel({mode,failures:1},async page=>{
      await subscribe(page).click();
      await expectActive(page);
      const verifications=await calls(page,'verify');
      assert.ok(verifications.length>=2&&verifications.length<=4);
      assert.deepEqual([...new Set(verifications.map(v=>v.reference))],[receipt]);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
      assert.ok((await calls(page,'finish')).every(v=>v.reference===receipt));
    });
  });
  for(const entry of ['reopen','foreground'])await t.test('the original web provider stays visible even with Apple sandbox history: '+entry,async()=>{
    await withPanel({},async page=>{
      if(entry==='reopen'){
        await page.evaluate(()=>sessionStorage.setItem('fixture-current-after-lemon','1'));
        await page.reload();
      }else{
        await setHandoff(page,'web-with-sandbox');
        await page.evaluate(reference=>{
          window.qa.current=reference;
          window.dispatchEvent(new Event('focus'));
        },receipt);
      }
      await page.getByText('Subscription ended',{exact:true}).waitFor();
      // Build 44 identifies the web provider on iOS without an external checkout.
      await page.getByText('This subscription is managed on the UnoMesa website.',{exact:true}).waitFor();
      await page.getByText('Previous subscription: UnoMesa website · Lemon Squeezy',{exact:true}).waitFor();
      assert.equal(await page.getByText('View subscription on the website',{exact:true}).count(),0);
      assert.equal(await page.locator('a[href*="billing"],a[href*="lemonsqueezy"],a[href*="checkout"]').count(),0);
      assert.equal(await page.getByText(/stay with the original provider/).count(),1);
      assert.equal(await page.getByRole('button',{name:'Subscribe',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Restore purchases'}).count(),0);
      assert.equal((await calls(page,'status')).filter(call=>call.reference===receipt).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
      assert.equal((await calls(page,'purchase')).length,0);
    });
  });
  for(const scenario of ['immediate','scheduled','new login'])await t.test('closing Apple management after Settings unmounts rechecks the signed current plan: '+scenario,async()=>{
    const immediate=scenario!=='scheduled';
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.__unomesaAppleDeviceProof=1;});
      await subscribe(page).click();
      await expectActive(page);
      await billingSettled(page);
      await page.evaluate(({receipt,immediate})=>{
        window.qa.current=receipt;
        window.qa.holdManage=true;
        if(immediate)window.qa.changeOnDismiss={reference:'100000000000095',localLag:true};
        else window.qa.selectInApple='com.unomesa.advanced.month';
      },{receipt,immediate});
      await page.locator('article').filter({has:page.getByRole('heading',{name:'Advanced'})}).getByRole('button',{name:'Change in App Store'}).click();
      await page.waitForFunction(()=>!!window.qa.closeManagement);
      await page.evaluate(()=>window.qa.hide());
      await page.getByRole('heading',{name:'Your subscription'}).waitFor({state:'detached'});
      await page.evaluate(scenario=>{
        window.qa.session.access_token=window.qa.tokenFor(scenario==='new login'?'second':'original',2);
        window.addEventListener('mrmaa:billing-updated',()=>{window.qa.recheckedOnReturn=true;},{once:true});
        window.qa.closeManagement();
      },scenario);
      await page.waitForFunction(()=>window.qa.recheckedOnReturn===true);
      assert.equal((await purchasedEvents(page)).length,scenario==='immediate'?2:1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
    });
  });

  for(const entry of ['manage','settings','delayed current'])await t.test('Apple immediate upgrade after an expired Apple plan: '+entry,async()=>{
    await withPanel({},async page=>{
      await setHandoff(page,'previous');
      await page.evaluate(()=>{window.__unomesaAppleDeviceProof=1;});
      await subscribe(page).click();
      await billingSettled(page);
      await expectActive(page);
      const nextReference='100000000000095';
      const start=(await calls(page,'status')).length;
      await page.evaluate(({entry,receipt,nextReference})=>{
        const change={reference:nextReference,localLag:entry==='delayed current'};
        window.qa.current=receipt;
        if(entry==='settings'){
          window.qa.current=nextReference;
          window.qa.activeChange=change;
          window.dispatchEvent(new Event('focus'));
        }else window.qa.changeOnDismiss=change;
      },{entry,receipt,nextReference});
      const higher=page.locator('article').filter({has:page.getByRole('heading',{name:'Advanced'})});
      if(entry!=='settings')await higher.getByRole('button',{name:'Change in App Store'}).click();
      await higher.getByRole('button',{name:'Current plan',exact:true}).waitFor();
      await billingSettled(page);
      const requests=(await calls(page,'status')).slice(start);
      assert.ok(requests.some(c=>c.reference===nextReference && c.deviceProof==='changed-period-device-jws'));
      assert.deepEqual(requests.filter(c=>c.reference===nextReference).map(c=>c.attempt),[undefined]);
      assert.equal(await page.getByText(/Access is still pending/).count(),0);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'restore')).length,0);
      assert.equal((await purchasedEvents(page)).length,entry==='settings'?1:2);
    });
  });
  for (const mode of ['test','live']) await t.test(mode+' paid plan changes open Apple management, then verify the scheduled plan',async()=>{
    await withPanel({mode},async page=>{
      // A completed sandbox purchase can coexist with an expired commercial period.
      if(mode==='test')await setHandoff(page,'released');
      await page.evaluate(()=>{window.qa.renewOff=true;});
      await subscribe(page).click();
      await expectActive(page);
      await page.getByText(/Automatic renewal is off/).waitFor();
      const attemptCount=(await calls(page,'prepare')).length;
      await page.evaluate(reference=>{window.qa.current=reference;window.qa.selectInApple='com.unomesa.basic.month';},receipt);
      const change=page.locator('article').filter({has:page.getByRole('heading',{name:'Basic'})}).getByRole('button',{name:'Change in App Store'});
      await change.click();
      await page.getByText(/Next renewal: Basic · Monthly/).waitFor();
      assert.ok(!await page.getByText(/Automatic renewal is off/).count());
      await page.getByText(/Your plan change is scheduled/).waitFor();
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'manage')).length,1);
      assert.ok((await calls(page,'status')).some(call=>call.reference===receipt));
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,attemptCount);
      await page.evaluate(()=>{window.qa.manageFails=true;});
      await change.click();
      await page.getByRole('alert').filter({hasText:mode==='test'?/Sandbox Apple Account → Manage/:/your name → Subscriptions/}).waitFor();
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  await t.test('107: four delayed Apple lookups recover the same signed receipt without a second sheet',async()=>{
    await withPanel({failures:4},async page=>{
      await page.evaluate(()=>{
        window.__unomesaAppleDeviceProof=1;
        Object.assign(window.qa,{lookupMissing:true,deviceProof:'synthetic-storekit-proof'});
        const wait=window.setTimeout.bind(window);
        window.setTimeout=(fn,ms,...args)=>wait(fn,[1000,3000,7000,12000].includes(ms)?15:ms,...args);
      });
      await subscribe(page).click();
      await expectActive(page);
      const checks=await calls(page,'verify');
      assert.equal(checks.length,5);
      assert.ok(checks.every(c=>c.reference===receipt && c.deviceProof==='synthetic-storekit-proof'));
      assert.ok((await calls(page,'sandboxEvidence')).some(c=>c.reference===receipt && c.productId==='com.unomesa.intermediate.month'));
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
    });
  });
  await t.test('a delayed verification can be retried without purchasing twice',async()=>{
    await withPanel({failures:99},async page=>{
      await subscribe(page).click();
      const recheck=page.getByRole('button',{name:/check purchase|verify purchase|retry verification/i});
      await recheck.waitFor({timeout:15_000});
      await page.waitForFunction(()=>!document.querySelector('section[aria-busy="true"]'),null,{timeout:15_000});
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'finish')).length,0);
      assert.deepEqual(await purchasedEvents(page),[]);
      const firstBatch=await calls(page,'verify');
      assert.ok(firstBatch.length>=2&&firstBatch.length<=4);
      await page.evaluate(()=>{window.qa.failures=0;});
      await recheck.click();
      await expectActive(page);
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      await billingSettled(page);
      assert.equal((await purchasedEvents(page)).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
      const proofs=[...await calls(page,'verify'),...await calls(page,'status')];
      assert.deepEqual([...new Set(proofs.map(c=>c.reference))],[receipt]);
    });
  });
  await t.test('Restore syncs StoreKit while a TestFlight purchase is awaiting verification and retries the original attempt',async()=>{
    await withPanel({requireSync:true},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:/check its status/i}).waitFor();
      await page.getByText('Free trial',{exact:true}).waitFor();
      await page.getByText('Your purchase still needs verification. Select Check purchase to retry.').waitFor();
      assert.equal(await page.getByText('Verifying your Intermediate purchase.').count(),0);
      await purchaseHelp(page);
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'restore')).length,1);
      const [prepared]=await calls(page,'prepare');
      const attempts=await calls(page,'verify');
      assert.ok(prepared&&attempts.length>=2);
      assert.ok(attempts.every(c=>c.reference===receipt&&c.attempt==='33333333-3333-4333-8333-333333333333'));
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),[receipt]);
      assert.equal(await page.getByRole('button',{name:'Check purchase'}).count(),0);
    });
  });
  await t.test('a returned Apple transaction with UM-AP-TOKEN holds the first checkout until the saved receipt can be verified',async()=>{
    await withPanel({foreign:true},async page=>{
      await page.evaluate(()=>{window.qa.firstGuard=true;});
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-TOKEN'}).waitFor();
      assert.equal((await calls(page,'arm_first_apple')).length,1);
      assert.equal(await page.getByRole('button',{name:/purchase history manually/}).count(),0);
      assert.equal(await subscribe(page).isEnabled(),false);
      assert.equal(await page.getByRole('button',{name:'Check purchase'}).isEnabled(),true);
      await page.evaluate(()=>{window.qa.emptyRestore=true;});
      await purchaseHelp(page);
      await page.getByRole('alert').filter({hasText:'UM-AP-TOKEN'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Discard unpaid checkout'}).count(),0);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'finish')).length,0);
      await page.evaluate(()=>{window.qa.foreign=false;});
      await page.getByRole('button',{name:'Check purchase'}).click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await purchasedEvents(page)).length,1);
    });
  });
  for(const alternative of ['current','older','different product','access pending','changed login'])await t.test('post-sheet token recovery checks a distinct signed receipt: '+alternative,async()=>{
    await withPanel({foreign:true},async page=>{
      const second='100000000000098';
      await page.evaluate(({second,alternative})=>{
        const qa=window.qa;qa.firstGuard=true;qa.currentAfterSheet=second;qa.scopedOwnReference=second;qa.switchLoginOnVerify=alternative==='changed login';
        qa.scopedOwnProof=alternative==='older'?{purchasedAt:1}:alternative==='different product'?
          {productId:'com.unomesa.basic.month',plan:'basic'}:alternative==='access pending'?{sandboxAccessPending:true}:{};
      },{second,alternative});
      await subscribe(page).click();
      if(alternative==='current'){
        await expectActive(page);
        assert.deepEqual((await calls(page,'finish')).map(v=>v.reference),[second]);
        assert.equal((await purchasedEvents(page)).length,1);
      }else{
        await page.getByRole('alert').filter({hasText:'UM-AP-TOKEN'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Check purchase'}).isEnabled(),true);
        assert.equal((await calls(page,'finish')).length,0);
        assert.equal((await purchasedEvents(page)).length,0);
      }
      assert.equal((await calls(page,'prepare')).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  await t.test('a claimed old sandbox receipt is ignored only after Apple proves it predates this checkout',async()=>{
    await withPanel({chain:'UM-AP-CLAIM-TEST'},async page=>{
      await page.evaluate(()=>Object.assign(window.qa,{firstGuard:true,historicalProof:'predates'}));
      await subscribe(page).click();
      await page.getByRole('status').filter({hasText:'Apple returned an expired test receipt'}).waitFor();
      const history=await calls(page,'status');
      assert.equal(history.length,1);
      assert.equal(history[0].reference,receipt);
      assert.equal(history[0].historicalAttempt,'33333333-3333-4333-8333-333333333333');
      assert.equal(await page.getByRole('alert').count(),0);
      assert.equal((await calls(page,'finish')).length,0);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.deepEqual(await purchasedEvents(page),[]);
      await page.evaluate(()=>{
        window.qa.current=window.qa.scopedOwnReference='100000000000098';
        window.dispatchEvent(new Event('unomesa:store-updated'));
      });
      await expectActive(page);
      await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
      assert.deepEqual((await calls(page,'finish')).map(call=>call.reference),['100000000000098']);
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  for(const replacement of ['none','current test','restore test','late test','live'])await t.test('only a separate verified sandbox purchase recovers an owned checkout after a sandbox claim: '+replacement,async()=>{
    await withPanel({chain:'UM-AP-CLAIM-TEST'},async page=>{
      const current='100000000000098';
      if(replacement==='current test'||replacement==='live'){
        await page.evaluate(({current,replacement})=>Object.assign(window.qa,{
          firstGuard:true,currentAfterSheet:current,scopedOwnReference:current,
          scopedOwnProof:replacement==='live'?{mode:'live'}:undefined,
        }),{current,replacement});
      }
      await subscribe(page).click();
      if(replacement!=='current test'){
        await page.getByRole('alert').filter({hasText:'UM-AP-CLAIM-TEST'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Check purchase'}).isEnabled(),true);
        assert.equal(await subscribe(page).isDisabled(),true);
        assert.deepEqual(await purchasedEvents(page),[]);
        assert.equal((await calls(page,'finish')).length,0);
      }
      if(replacement==='restore test'){
        await page.evaluate(current=>Object.assign(window.qa,{scopedOwnReference:current,restoreList:[{reference:current}]}),current);
        await purchaseHelp(page);
      }
      if(replacement==='late test'){
        await page.evaluate(current=>{
          Object.assign(window.qa,{current,scopedOwnReference:current});
          window.dispatchEvent(new Event('unomesa:store-updated'));
        },current);
      }
      if(replacement==='current test'||replacement==='restore test'||replacement==='late test'){
        await expectActive(page);
        await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
        assert.deepEqual((await calls(page,'finish')).map(call=>call.reference),[current]);
      }
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  for(const proof of ['owned','empty','pending','unrelated history'])await t.test('restore an armed trial with no local receipt from V88: '+proof,async()=>{
    await withPanel({},async page=>{
      await page.evaluate(({receipt,proof})=>{
        const qa=window.qa;qa.firstState=proof==='pending'?'pending':'armed';qa.emptyRestore=true;
        qa.currentAfterRestore=proof==='owned'||proof==='unrelated history'?receipt:null;
        if(proof==='unrelated history')qa.unrelatedEnded=true;
        window.dispatchEvent(new Event('focus'));
      },{receipt,proof});
      await page.getByRole('status').filter({hasText:proof==='pending'?/Apple still needs to confirm/i:/check its status here/i}).waitFor();
      await purchaseHelp(page);
      if(proof==='owned'){
        await expectActive(page);assert.equal((await purchasedEvents(page)).length,1);
      }else{
        await billingSettled(page);
        assert.equal((await purchasedEvents(page)).length,0);
        assert.equal((await calls(page,'finish')).length,0);
        assert.equal(await page.getByRole('button',{name:'Discard unpaid checkout'}).count(),proof==='empty'?1:0);
      }
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
      assert.equal((await calls(page,'abandon_handoff')).length,0);
    });
  });
  for(const device of ['apple','google_play'])await t.test('a bounded Apple attempt returns to the normal '+device+' catalog after expiring',async()=>{
    await withPanel({device},async page=>{
      await page.evaluate(()=>{
        window.qa.firstState='armed';window.qa.firstRetryAt=Date.now()+4000;
        window.dispatchEvent(new Event('focus'));
      });
      const help=device==='apple'?/try again when this attempt expires/i:/there is an unfinished Apple checkout/i;
      await page.getByRole('status').filter({hasText:help}).waitFor();
      assert.equal(await subscribe(page).count(),0);
      assert.equal(await page.getByRole('button',{name:'Check my Apple purchase history manually'}).count(),0);

      await page.clock.fastForward(4500);
      await subscribe(page).waitFor();
      assert.equal(await subscribe(page).isEnabled(),true);
      assert.equal(await page.getByRole('status').filter({hasText:help}).count(),0);
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
      assert.equal((await calls(page,'abandon_handoff')).length,0);
    },new Date('2032-11-04T11:57:00Z'));
  });
  for(const paid of [true,false])await t.test('a checkout intent can expire before the exact returned receipt is verified: paid='+paid,async()=>{
    await withPanel({},async page=>{
      await page.evaluate(({receipt,paid})=>{
        Object.assign(window.qa,{firstGuard:true,expiredAttempt:true,
          currentAfterSheet:paid?receipt:null,foreign:!paid,historicalProof:paid?'uncertain':'predates'});
      },{receipt,paid});
      await subscribe(page).click();
      if(paid){
        await expectActive(page);
        assert.equal((await purchasedEvents(page)).length,1);
      }else{
        await page.getByRole('status').filter({hasText:'Apple returned an expired test receipt'}).waitFor();
        assert.equal((await purchasedEvents(page)).length,0);
        assert.equal((await calls(page,'finish')).length,0);
      }
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'restore')).length,0);
    });
  });
  for(const outcome of ['expired','late purchase','wrong plan','access pending'])await t.test('a historical receipt at checkout is recovered without another Apple sheet: '+outcome,async()=>{
    await withPanel({foreign:true},async page=>{
      await page.evaluate(()=>{
        Object.assign(window.qa,{firstGuard:true,firstRetryAt:Date.now()+8000,historicalProof:'predates'});
      });
      await subscribe(page).click();
      await page.getByRole('status').filter({hasText:'Apple returned an expired test receipt'}).waitFor();
      await billingSettled(page);
      assert.equal(await page.getByRole('alert').count(),0);
      assert.equal(await page.getByRole('button',{name:'Check purchase'}).count(),1);
      assert.deepEqual(await purchasedEvents(page),[]);
      if(outcome==='expired'){
        await page.clock.fastForward(8500);
        await subscribe(page).waitFor();
        assert.equal(await subscribe(page).isEnabled(),true);
      }else{
        await page.evaluate(outcome=>{
          const qa=window.qa;
          qa.current=qa.scopedOwnReference='100000000000098';
          qa.scopedOwnProof=outcome==='wrong plan'?{productId:'com.unomesa.basic.month',plan:'basic'}:
            outcome==='access pending'?{sandboxAccessPending:true}:{};
          window.dispatchEvent(new Event('unomesa:store-updated'));
        },outcome);
        await page.clock.fastForward(300);
        await page.waitForFunction(()=>window.qa.calls.some(c=>c.action==='status'&&c.reference===window.qa.current));
        await billingSettled(page);
        if(outcome==='late purchase')await page.waitForFunction(()=>window.qa.purchasedEvents.length===1);
        else assert.deepEqual(await purchasedEvents(page),[]);
      }
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'restore')).length,0);
      assert.equal((await calls(page,'cancel_first_apple')).length,0);
      assert.equal((await calls(page,'finish')).filter(c=>c.reference===receipt).length,0);
    },new Date('2032-11-04T11:57:00Z'));
  });
  for(const history of ['predates','uncertain'])await t.test('the saved reference is cleared only by signed older history during Restore: '+history,async()=>{
    await withPanel({foreign:true},async page=>{
      await page.evaluate(()=>{window.qa.firstGuard=true;window.qa.firstRetryAt=Date.now()+4000;});
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-TOKEN'}).waitFor();
      await page.evaluate(history=>{window.qa.emptyRestore=true;window.qa.historicalProof=history;},history);
      await purchaseHelp(page);
      await billingSettled(page);
      const historyChecks=(await calls(page,'status')).filter(call=>!!call.historicalAttempt);
      assert.equal(historyChecks.length,2); // at checkout, then once after explicit sync
      assert.equal(historyChecks[0].reference,receipt);

      await page.clock.fastForward(4500);
      await subscribe(page).waitFor();
      assert.equal(await subscribe(page).isEnabled(),history==='predates');
      assert.equal((await calls(page,'finish')).length,0);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'abandon_handoff')).length,0);
    },new Date('2032-11-04T11:57:00Z'));
  });
  await t.test('the initial scoped receipt lookup shows its diagnostic and can recover on Retry without a purchase',async()=>{
    await withPanel({initialCurrent:true,foreign:true},async page=>{
      await page.getByRole('status').filter({hasText:/could not confirm.*UM-AP-TOKEN/i}).waitFor();
      await page.evaluate(()=>{window.qa.foreign=false;});
      await page.getByRole('button',{name:'Retry',exact:true}).click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
    });
  });
  for(const chain of ['UM-AP-CHAIN','UM-AP-CHAIN-TEST','UM-AP-CHAIN-OTHER','UM-AP-CHAIN-OTHER-TEST']) await t.test('a rejected Apple chain prevents repeat checkout and gives localized recovery actions: '+chain,async()=>{
    await withPanel({chain},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:chain}).waitFor();
      const warning=await page.getByRole('alert').innerText();
      assert.equal(warning.includes('Sandbox'),chain.endsWith('-TEST'));
      assert.equal(warning.includes('belongs to another UnoMesa restaurant'),chain.includes('-OTHER'));
      assert.equal(await page.getByText('Check the Apple account used by TestFlight').count(),chain.endsWith('-TEST')?1:0);
      assert.equal(await page.getByRole('button',{name:'Subscribe',exact:true}).count(),3);
      assert.equal(await page.locator('button:enabled').filter({hasText:'Subscribe'}).count(),0);
      await purchaseHelp(page);
      await page.getByRole('alert').filter({hasText:chain}).waitFor();
      assert.equal((await calls(page,'restore')).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'finish')).length,0);
      assert.equal(await page.getByText('Active',{exact:true}).count(),0);
      await page.reload();
      await page.getByRole('alert').filter({hasText:chain}).waitFor();
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'verify')).length,0);
      assert.equal((await calls(page,'purchase')).length,0);
      await page.evaluate(()=>{window.qa.chain=null;});
      await purchaseHelp(page);
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,0);
    });
  });
  await t.test('Spanish billing messages preserve the signed sandbox diagnosis',async()=>{
    await withPanel({language:'es',chain:'UM-AP-CHAIN-TEST'},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:/cuenta Sandbox de Apple.*UM-AP-CHAIN-TEST/}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Restaurar compras',exact:true}).count(),0);
      await page.getByText('Ayuda con una compra',{exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'Restaurar compras',exact:true}).isEnabled(),true);
      assert.equal(await subscribe(page).isDisabled(),true);
    });
  });
  await t.test('only a completed scoped sync with no receipts releases a rejected chain after changing store account',async()=>{
    await withPanel({chain:'UM-AP-CHAIN-TEST'},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      await page.evaluate(()=>{window.qa.restoreFails=true;window.qa.emptyRestore=true;});
      await purchaseHelp(page);
      await page.getByRole('alert').waitFor();
      assert.equal(await subscribe(page).isDisabled(),true);
      await page.evaluate(()=>{window.qa.restoreFails=false;window.qa.newPurchase='100000000000094';});
      await purchaseHelp(page);
      await page.getByText(/Apple found no purchases for this restaurant/).waitFor();
      assert.equal((await calls(page,'purchase')).length,1);
      await subscribe(page).click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,2);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000094']);
    });
  });
  await t.test('a rejected purchase reference automatically recovers a different verified current transaction from the same store token',async()=>{
    await withPanel({chain:'UM-AP-CHAIN-TEST'},async page=>{
      await page.evaluate(()=>{window.qa.otherRestoredReceipt=true;window.qa.current='100000000000090';});
      await subscribe(page).click();
      await page.getByText('Apple confirmed your current subscription for this restaurant.',{exact:false}).waitFor();
      assert.equal(await page.getByText('Active',{exact:true}).count(),1);
      assert.equal(await page.getByText('Basic',{exact:true}).count(),2);
      assert.equal(await page.getByRole('alert').count(),0);
      assert.equal((await calls(page,'restore')).length,0);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000090']);
      const checks=await calls(page,'verify');
      assert.equal(checks.length,2);
      assert.equal(checks[1].attempt,undefined);
    });
  });
  await t.test('a newly restored transaction for this restaurant replaces a rejected chain by independent proof',async()=>{
    await withPanel({chain:'UM-AP-CHAIN-TEST'},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      await page.evaluate(()=>{window.qa.otherRestoredReceipt=true;});
      await purchaseHelp(page);
      await page.getByText('Active',{exact:true}).waitFor();
      assert.equal(await page.getByRole('alert').count(),0);
      assert.equal(await page.getByText('Basic',{exact:true}).count(),2);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000090']);
    });
  });
  for(const oldFirst of [true,false])await t.test('restore checks independent signed references when a rejected historical transaction is also present, oldFirst='+oldFirst,async()=>{
    await withPanel({chain:'UM-AP-CHAIN-TEST'},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      await page.evaluate(({receipt,oldFirst})=>{
        window.qa.otherRestoredReceipt=true;
        window.qa.restoreList=[{reference:receipt},{reference:'100000000000090'}];
        if(!oldFirst)window.qa.restoreList.reverse();
      },{receipt,oldFirst});
      await purchaseHelp(page);
      await page.getByText(/Purchase verified/i).waitFor();
      assert.equal(await page.getByRole('alert').count(),0);
      assert.equal(await page.getByText('Active',{exact:true}).count(),1);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000090']);
    });
  });
  await t.test('an explicit purchase settles exactly its authorized, expired sandbox receipt and preserves the trial',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.qa.expiredTest={};});
      await subscribe(page).click();
      await page.getByText(/earlier test purchase ended and has finished syncing/i).waitFor();
      assert.equal(await subscribe(page).isEnabled(),true);
      assert.equal(await page.getByText('Free trial',{exact:true}).count(),1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),[receipt]);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.ok((await calls(page,'verify'))[0].resolveExpiredSandbox);
      await purchaseHelp(page);
      await page.getByText(/earlier test purchase ended and has finished syncing/i).waitFor();
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),[receipt,receipt]);
      assert.equal((await calls(page,'purchase')).length,1);
    });
  });
  await t.test('a pending receipt is not settled automatically on mount and can be settled through the explicit Check button',async()=>{
    await withPanel({requireSync:true},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      await page.evaluate(()=>sessionStorage.setItem('fixture-terminal-after-reload','true'));
      await page.reload();
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'finish')).length,0);
      assert.equal((await calls(page,'verify'))[0].resolveExpiredSandbox,undefined);
      await page.getByRole('button',{name:'Check purchase',exact:true}).click();
      await page.getByText(/earlier test purchase ended and has finished syncing/i).waitFor();
      assert.equal((await calls(page,'verify')).at(-1).resolveExpiredSandbox,true);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),[receipt]);
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal(await subscribe(page).isEnabled(),true);
      assert.equal(await page.getByText('Free trial',{exact:true}).count(),1);
    });
  });
  await t.test('a scoped explicit restore retries a stale checkout intent once without the attempt for the same signed reference',async()=>{
    await withPanel({requireSync:true},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      await page.evaluate(()=>{window.qa.expiredTest={};window.qa.staleAttempt=true;});
      await purchaseHelp(page);
      await page.getByText(/earlier test purchase ended and has finished syncing/i).waitFor();
      const attempts=(await calls(page,'verify')).slice(-2);
      assert.ok(attempts[0].attempt);
      assert.equal(attempts[1].attempt,undefined);
      assert.ok(attempts.every(c=>c.reference===receipt&&c.resolveExpiredSandbox===true));
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),[receipt]);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal(await page.getByText('Free trial',{exact:true}).count(),1);
    });
  });
  await t.test('an interrupted terminal acknowledgement remains recoverable after reload with an explicit scoped restore',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.qa.expiredTest={};window.qa.finishFails=true;});
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'finish syncing'}).waitFor();
      assert.equal(await subscribe(page).isDisabled(),true);
      await page.reload();
      await page.getByRole('status').filter({hasText:'finish syncing'}).waitFor();
      assert.equal((await calls(page,'finish')).length,0);
      assert.equal((await calls(page,'verify')).length,0);
      await page.evaluate(()=>{window.qa.expiredTest={};});
      await purchaseHelp(page);
      await page.getByText(/earlier test purchase ended and has finished syncing/i).waitFor();
      assert.equal(await subscribe(page).isEnabled(),true);
      assert.equal(await page.getByText('Free trial',{exact:true}).count(),1);
      assert.equal((await calls(page,'purchase')).length,0);
      const [restored]=await calls(page,'verify');
      assert.equal(restored.attempt,undefined);
      assert.equal(restored.resolveExpiredSandbox,true);
    });
  });
  for(const override of [{mode:'live'},{finishReference:'100000000000999'}]) await t.test('a malformed terminal response cannot finish or activate another purchase '+JSON.stringify(override),async()=>{
    await withPanel({},async page=>{
      await page.evaluate(override=>{window.qa.expiredTest=override;},override);
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'finish')).length,0);
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal(await page.getByText('Free trial',{exact:true}).count(),1);
    });
  });
  await t.test('a failed AppStore.sync fallback and a passive current cannot finish even an exact terminal receipt',async()=>{
    await withPanel({restoreFails:true},async page=>{
      await page.evaluate(receipt=>{window.qa.current=receipt;window.qa.expiredTest={};window.dispatchEvent(new Event('unomesa:store-updated'));},receipt);
      await page.waitForFunction(()=>window.qa.calls.some(c=>c.action==='status'));
      await purchaseHelp(page);
      await page.getByRole('alert').waitFor();
      assert.equal((await calls(page,'finish')).length,0);
      for(const c of [...await calls(page,'verify'),...await calls(page,'status')])assert.equal(c.resolveExpiredSandbox,undefined);
    });
  });
  await t.test('when Apple returns multiple references, settling an expired record leaves the independently verified current plan visible',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(receipt=>{
        window.qa.expiredTest={};
        window.qa.otherRestoredReceipt=true;
        window.qa.restoreList=[{reference:'100000000000090'},{reference:receipt}];
      },receipt);
      await purchaseHelp(page);
      await page.getByText('Purchase verified.',{exact:false}).waitFor();
      assert.equal(await page.getByText('Basic',{exact:true}).count(),2);
      assert.equal(await page.getByText('Active',{exact:true}).count(),1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000090',receipt]);
      assert.equal((await calls(page,'purchase')).length,0);
    });
  });
  await t.test('a historical transaction can release a rejected receipt after verified termination',async()=>{
    await withPanel({chain:'UM-AP-CHAIN-TEST'},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      await page.evaluate(()=>{window.qa.chain=undefined;window.qa.terminal=true;});
      await purchaseHelp(page);
      await page.getByText(/previous purchase period ended/i).waitFor();
      assert.equal(await subscribe(page).isEnabled(),true);
      assert.equal((await calls(page,'finish')).length,0);
    });
  });
  for(const claim of ['UM-AP-CLAIM','UM-AP-CLAIM-TEST'])await t.test('a claimed Apple transaction blocks checkout until the changed store account syncs: '+claim,async()=>{
    await withPanel({initialCurrent:true,chain:claim},async page=>{
      await page.getByRole('status').filter({hasText:claim}).waitFor();
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal(await page.getByText('Check the Apple account used by TestFlight').count(),claim.endsWith('-TEST')?1:0);
      await purchaseHelp(page);
      await page.getByRole('alert').filter({hasText:claim}).waitFor();
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'finish')).length,0);

      // A failed explicit restore must not cache empty history. A passive
      // lookup that fails to reach the store cannot release the known claim.
      const previousReads=(await calls(page,'status')).length;
      await page.evaluate(()=>{
        window.qa.chain=undefined;window.qa.network=true;
        window.dispatchEvent(new Event('focus'));
      });
      await page.waitForFunction(n=>window.qa.calls.filter(c=>c.action==='status').length>n,previousReads);
      await page.waitForFunction(()=>!document.querySelector('section[aria-busy="true"]'));
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'prepare')).length,0);

      await page.evaluate(()=>{
        window.qa.network=false;window.qa.current=null;window.qa.emptyRestore=true;
        window.qa.newPurchase='100000000000091';
      });
      await purchaseHelp(page);
      await page.getByText(/Apple found no purchases for this restaurant/).waitFor();
      // A successful explicit sync alone must enable checkout, even when
      // StoreKit never emits a separate transaction update for the empty account.
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent==='Subscribe'&&!button.disabled));
      const currentReads=(await calls(page,'current')).length;
      await page.evaluate(()=>window.dispatchEvent(new Event('unomesa:store-updated')));
      await page.waitForFunction(n=>window.qa.calls.filter(c=>c.action==='current').length>n,currentReads);
      await subscribe(page).click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000091']);
    });
  });
  await t.test('reading a mismatched current transaction blocks purchase until the current store account changes',async()=>{
    await withPanel({initialCurrent:true,chain:'UM-AP-CHAIN-TEST'},async page=>{
      await page.getByRole('status').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      assert.equal(await subscribe(page).isDisabled(),true);
      await page.evaluate(()=>{window.qa.current=null;window.qa.emptyRestore=true;});
      await page.getByRole('button',{name:'Retry',exact:true}).click();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent==='Subscribe'&&!button.disabled));
      assert.equal((await calls(page,'restore')).length,0);
      assert.equal(await subscribe(page).isEnabled(),true);
      assert.equal((await calls(page,'purchase')).length,0);
    });
  });
  await t.test('recovering a verified entitlement through a different historical reference does not finish that transaction',async()=>{
    await withPanel({},async page=>{
      await page.evaluate(()=>{window.qa.noFinish=true;});
      await purchaseHelp(page);
      await expectActive(page);
      assert.equal((await calls(page,'finish')).length,0);
    });
  });
  for(const canonicalPaid of [false,true])await t.test('a passive Apple ownership mismatch discards the device preview and shows the authoritative account, paid='+canonicalPaid,async()=>{
    await withPanel({},async page=>{
      await purchaseHelp(page);
      await expectActive(page);
      await page.evaluate(({receipt,canonicalPaid})=>{
        window.qa.current=receipt;window.qa.chain='UM-AP-CHAIN-TEST';window.qa.canonicalPaid=canonicalPaid;
        window.dispatchEvent(new Event('unomesa:store-updated'));
      },{receipt,canonicalPaid});
      await page.getByRole('status').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      if(canonicalPaid){
        await page.getByText('Active',{exact:true}).waitFor();
        assert.equal(await page.getByText('Basic',{exact:true}).count(),2);
      }else{
        await page.getByText('Free trial',{exact:true}).waitFor();
        assert.equal(await page.getByText('Active',{exact:true}).count(),0);
      }
      assert.equal((await calls(page,'purchase')).length,0);
    });
  });
  for(const change of ['network','empty','expired','sandboxEnded','revoked','purchaseMismatch'])await t.test('canonical trial after a verified sandbox preview and '+change,async()=>{
    await withPanel({},async page=>{
      await purchaseHelp(page);
      await expectActive(page);
      if(change==='purchaseMismatch'){
        await page.evaluate(reference=>{window.qa.current=reference;window.qa.chain='UM-AP-CHAIN-TEST';},receipt);
        await page.locator('article').filter({has:page.getByRole('heading',{name:'Basic'})}).getByRole('button').click();
        await page.getByRole('alert').filter({hasText:'UM-AP-CHAIN-TEST'}).waitFor();
      }else if(change==='empty'){
        await page.evaluate(()=>{window.qa.emptyRestore=true;});
        await purchaseHelp(page);
        await page.getByText(/Apple found no purchases/).waitFor();
      }else{
        await page.evaluate(({receipt,change})=>{
          window.qa.current=receipt;
          if(change==='revoked')window.qa.sandboxEnded='revoked';
          else window.qa[change==='expired'?'terminal':change]=true;
          window.dispatchEvent(new Event('unomesa:store-updated'));
        },{receipt,change});
      }
      if(change==='network'){
        await page.waitForFunction(()=>window.qa.calls.some(c=>c.action==='status'));
        await page.waitForFunction(()=>!document.querySelector('section[aria-busy="true"]'));
        await expectActive(page);
      }else{
        await page.getByText('Free trial',{exact:true}).waitFor();
        assert.equal(await page.getByText('Active',{exact:true}).count(),0);
      }
    });
  });
  await t.test('an open verified sandbox preview automatically returns to the original trial at its signed boundary',async()=>{
    await withPanel({},async page=>{
      await page.clock.install({time:new Date('2026-12-01T12:00:00Z')});
      await page.evaluate(()=>{window.qa.proofEnds=new Date(Date.now()+60000).toISOString();});
      await purchaseHelp(page);
      await expectActive(page);
      await page.evaluate(()=>{window.qa.current=null;});
      await page.clock.fastForward('01:01');
      await page.getByText('Free trial',{exact:true}).waitFor();
      await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Subscribe'&&!b.disabled));
      assert.equal(await page.getByText('Active',{exact:true}).count(),0);
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'restore')).length,1);
    });
  });
  await t.test('restoring another valid transaction keeps the original unverified receipt and checkout stays blocked',async()=>{
    await withPanel({otherRestoredReceipt:true,failures:99},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      await purchaseHelp(page);
      await page.getByText('Active',{exact:true}).waitFor();
      await page.getByRole('alert').waitFor();
      await page.getByText('Your purchase still needs verification. Select Check purchase to retry.').waitFor();
      assert.equal(await page.getByText('Verifying your Intermediate purchase.').count(),0);
      assert.equal(await page.getByRole('button',{name:'Check purchase'}).isEnabled(),true);
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),['100000000000090']);
      const checked=await calls(page,'verify');
      assert.ok(checked.some(c=>c.reference==='100000000000090'&&!c.attempt));
      assert.ok(checked.filter(c=>c.reference===receipt).every(c=>c.attempt==='33333333-3333-4333-8333-333333333333'));
    });
  });
  await t.test('pending purchase stays scoped to its owner and restaurant and resumes on returning',async()=>{
    await withPanel({failures:99},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor({timeout:15_000});
      const check=page.getByRole('button',{name:'Check purchase'});
      assert.equal(await check.isEnabled(),true);
      const verifiedBeforeSwitch=(await calls(page,'verify')).length;
      await page.evaluate(()=>window.qa.open('55555555-5555-4555-8555-555555555555'));
      await page.getByText('Free trial',{exact:true}).waitFor();
      assert.equal(await check.count(),0);
      assert.equal((await calls(page,'verify')).length,verifiedBeforeSwitch);
      await page.evaluate(()=>{
        window.qa.failures=0;
        window.qa.open(window.qa.restaurant);
      });
      await expectActive(page);
      assert.equal((await calls(page,'prepare')).length,1);
      assert.equal((await calls(page,'purchase')).length,1);
      const receipts=await calls(page,'verify');
      assert.ok(receipts.every(c=>c.reference===receipt && c.restaurant_id==='11111111-1111-4111-8111-111111111111'));
    });
  });
  await t.test('a lost StoreKit finish acknowledgement leaves the verified plan active',async()=>{
    await withPanel({finishFails:true},async page=>{
      await subscribe(page).click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'finish')).length,1);
    });
  });
  await t.test('after page reload the pending receipt is verified before asking for payment',async()=>{
    await withPanel({failures:99},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor({timeout:15_000});
      await page.evaluate(()=>sessionStorage.setItem('fixture-next-page-failures','0'));
      await page.reload();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
      assert.ok((await calls(page,'verify')).some(c=>c.reference===receipt));
    });
  });
  await t.test('malformed positive verification cannot finish the purchase or mark it active',async()=>{
    await withPanel({malformed:true},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor({timeout:15_000});
      assert.equal(await page.getByRole('button',{name:'Check purchase'}).isEnabled(),true);
      assert.equal(await page.getByText('Active',{exact:true}).count(),0);
      assert.equal(await page.getByText(/Purchase verified/i).count(),0);
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'finish')).length,0);
    });
  });
  await t.test('restoring an older failing record preserves the successfully restored plan',async()=>{
    await withPanel({extraOld:true},async page=>{
      await purchaseHelp(page);
      await page.waitForFunction(()=>!document.querySelector('section[aria-busy="true"]'));
      await expectActive(page);
      await page.getByText(/Purchase verified/i).waitFor();
      const verifications=await calls(page,'verify');
      assert.deepEqual(verifications.map(c=>c.reference),[receipt,'100000000000079']);
      assert.deepEqual((await calls(page,'finish')).map(c=>c.reference),[receipt]);
      assert.equal((await calls(page,'purchase')).length,0);
    });
  });
  for(const foreign of [false,true]) await t.test('failed native restore checks scoped current receipt, foreign='+foreign,async()=>{
    await withPanel({restoreFails:true,foreign},async page=>{
      await page.evaluate(reference=>{window.qa.current=reference;},receipt);
      await purchaseHelp(page);
      if(foreign){
        await page.getByRole('alert').filter({hasText:/could not confirm.*UM-AP-TOKEN/i}).waitFor();
        assert.equal(await page.getByText('Active',{exact:true}).count(),0);
        assert.equal((await calls(page,'finish')).length,0);
      }else{
        await expectActive(page);
      }
      const currents = await calls(page,'current');
      assert.ok(currents.length>=2 && currents.every(c=>c.accountToken==='22222222-2222-4222-8222-222222222222'));
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
    });
  });
});

test('website preserves Apple after expiry and blocks reopening a prior cross-provider offer',async t=>{
  if(process.env.UNOMESA_RUN_BROWSER_TESTS!=='1')return t.skip('Enable the opt-in browser suite');
  const playwright=require('playwright');
  const executablePath=process.env.UNOMESA_BROWSER_EXECUTABLE||playwright.chromium.executablePath();
  if(!fs.existsSync(executablePath))return t.skip('Chromium is unavailable');
  const js=await buildFixture(true);
  const browser=await playwright.chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>{
    const id='11111111-1111-4111-8111-111111111111';
    const qa=window.qa={restaurant:id,phase:'paid',calls:[],session:{access_token:'fixture',user:{id:'owner'}},
      rpc(name,args){
        if(args.p_restaurant!==id)throw new Error('wrong restaurant');
        const web=this.phase==='web'||this.phase==='hold';
        const oldLemon=this.phase==='hold-apple-after-lemon';
        const active=this.phase==='paid'||this.phase==='web';
        if(name==='v2_billing_source')return {data:{provider:web?'lemon_squeezy':'apple',mode:'live',can_checkout:!active,
          management_provider:this.phase==='web'||oldLemon?'lemon_squeezy':'apple',source_ended:this.phase==='ended',can_switch_provider:false,previous_provider:oldLemon?'lemon_squeezy':web?'apple':null,
          checkout_pending:this.phase==='hold'||oldLemon,has_subscription:this.phase!=='hold'&&!oldLemon,late_apple_charge:this.lateApple===true}};
        if(name==='v2_plan_change_status')return {data:{pending:false,mode:'live'}};
        if(name!=='v2_account_billing')throw new Error(name);
        return {data:{id,billing_root_id:id,is_owner:true,trial_exempt:false,can_write:active,
          plan_code:'basic',billing_cycle:'month',branch_capacity:1,subscription_status:active?'active':'cancelled',
          billing_current_period_end:active?'2099-02-01':'2000-02-01',billing_cancel_at_period_end:this.phase==='paid',
          trial_ends_at:'2099-01-01'}};
      }};
    window.fetch=async(url,options)=>{
      const body=JSON.parse(options.body);qa.calls.push({url,body});
      if(body.restaurant_id!==id)throw new Error('wrong restaurant');
      if(url==='/api/billing/refresh'){qa.phase='ended';return {ok:true,json:async()=>({verified:true,status:'cancelled'})};}
      if(url==='/api/billing/checkout'){
        if(qa.phase==='hold' && body.resume_checkout!==true)throw new Error('Duplicate purchase attempt');
        qa.phase='hold';return {ok:true,json:async()=>({url:'https://pay.example.test'})};
      }
      throw new Error('unexpected request '+url);
    };
  });
  await page.route('**/*',route=>route.fulfill(route.request().url().endsWith('/app.js')
    ? {contentType:'text/javascript',body:js}
    : {contentType:'text/html',body:'<div id="app"></div><script src="/app.js"></script>'}));
  await page.goto('http://localhost/mobile');
  await page.getByText('Active',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Manage with Apple'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Pay now'}).count(),0);
  await page.evaluate(()=>{window.qa.phase='unconfirmed';window.dispatchEvent(new Event('focus'));});
  await page.getByText('Subscription ended',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'View Apple subscriptions'}).getAttribute('href'),'https://apps.apple.com/account/subscriptions');
  assert.equal(await page.getByRole('button',{name:'Pay now'}).count(),0);
  assert.equal(await page.getByText(/Web payments are processed/).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.qa.calls.map(c=>c.url)),['/api/billing/refresh']);
  await page.evaluate(()=>{window.qa.phase='hold';window.dispatchEvent(new Event('focus'));});
  await page.getByText('Unconfirmed purchase',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Pay now'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Reopen pending checkout'}).count(),0);
  assert.equal(await page.getByRole('link',{name:'Manage with Apple'}).getAttribute('href'),'https://apps.apple.com/account/subscriptions');
  await page.evaluate(()=>{window.qa.phase='web';window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('unomesa:billing-return'));});
  await page.getByText('Purchased through: UnoMesa website · Lemon Squeezy',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Cancel subscription',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Manage with Apple'}).count(),0);
  assert.equal(await page.getByRole('link',{name:'View Apple subscriptions'}).count(),0);
  await page.evaluate(()=>{window.qa.lateApple=true;window.dispatchEvent(new Event('focus'));});
  await page.getByRole('alert').filter({hasText:/Apple reports a separate subscription/}).waitFor();
  assert.equal(await page.getByRole('link',{name:'View Apple subscriptions'}).getAttribute('href'),'https://apps.apple.com/account/subscriptions');
  await page.evaluate(()=>{window.qa.phase='hold-apple-after-lemon';window.qa.lateApple=false;window.dispatchEvent(new Event('focus'));});
  await page.getByText(/If you were charged for an earlier checkout in another store/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Manage subscription'}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Pay now'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Reopen pending checkout'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.qa.calls.map(c=>c.url)),['/api/billing/refresh']);
  assert.deepEqual(errors,[]);
});

test('web checkout return unlocks an expired Lemon subscription only after the current source confirms it',async t=>{
  if(process.env.UNOMESA_RUN_BROWSER_TESTS!=='1')return t.skip('Enable the opt-in browser suite');
  const playwright=require('playwright');
  const executablePath=process.env.UNOMESA_BROWSER_EXECUTABLE||playwright.chromium.executablePath();
  if(!fs.existsSync(executablePath))return t.skip('Chromium is unavailable');
  const js=await buildFixture(true);
  const browser=await playwright.chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(6500);
  await page.addInitScript(()=>{
    const id='11111111-1111-4111-8111-111111111111';
    const qa=window.qa={restaurant:id,release:false,checks:0,session:{access_token:'fixture',user:{id:'owner'}},
      rpc(name,args){
        if(args.p_restaurant!==id)throw new Error('wrong restaurant');
        if(name==='v2_billing_source')return {data:{provider:'lemon_squeezy',mode:'live',has_subscription:true,can_switch_provider:this.release}};
        if(name!=='v2_account_billing')throw new Error(name);
        return {data:{id,billing_root_id:id,is_owner:true,trial_exempt:false,can_write:false,plan_code:'intermediate',
          billing_cycle:'month',branch_capacity:1,subscription_status:'cancelled',billing_current_period_end:'2000-02-01'}};
      }};
    window.fetch=async url=>{
      if(url!=='/api/billing/refresh')throw new Error('unexpected '+url);
      qa.checks++;
      qa.release=qa.checks>=2;
      return {ok:true,json:async()=>({verified:true,provider_status:'expired',can_checkout:true})};
    };
  });
  await page.route('**/*',route=>route.fulfill(route.request().url().endsWith('/app.js')
    ? {contentType:'text/javascript',body:js}
    : {contentType:'text/html',body:'<div id="app"></div><script src="/app.js"></script>'}));
  await page.goto('http://localhost/billing?billing=return');
  const refresh=page.getByRole('button',{name:'Refresh status'});
  const pay=page.getByRole('button',{name:'Pay now',exact:true}).first();
  await refresh.click();
  await page.getByText('Status updated and verified with Lemon Squeezy.').waitFor();
  assert.equal(await pay.count(),0);
  await refresh.click();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Pay now'&&!b.disabled));
  assert.equal(await page.getByText('Verifying payment…',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>window.qa.checks),2);
});

test('website identifies only an existing verified test subscription and never guesses how to pay for a first plan',async t=>{
  if(process.env.UNOMESA_RUN_BROWSER_TESTS!=='1')return t.skip('Enable the opt-in browser suite');
  const playwright=require('playwright');
  const executablePath=process.env.UNOMESA_BROWSER_EXECUTABLE||playwright.chromium.executablePath();
  if(!fs.existsSync(executablePath))return t.skip('Chromium is unavailable');
  const js=await buildFixture(true,null);
  const browser=await playwright.chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const language of ['en','es']){
    const page=await browser.newPage();page.setDefaultTimeout(5000);
    await page.addInitScript(language=>{
      const id='11111111-1111-4111-8111-111111111111';
      window.qa={restaurant:id,language,phase:'trial',session:{access_token:'fixture',user:{id:'owner'}},
        rpc(name,args){
          if(args.p_restaurant!==id)throw new Error('wrong restaurant');
          const paid=['live','test'].includes(this.phase),hold=['checkout','approved'].includes(this.phase);
          if(name==='v2_billing_source' && this.phase.startsWith('apple-'))return {data:{provider:null,mode:null,first_apple_state:this.phase.split('-')[1]}};
          if(name==='v2_billing_source')return {data:{provider:paid||hold?'lemon_squeezy':null,mode:paid?this.phase:null,has_subscription:paid,
            can_checkout:!paid&&!hold,checkout_pending:hold,payment_pending:this.phase==='approved',resume_checkout:this.phase==='checkout'}};
          if(name==='v2_plan_change_status')return {data:{pending:false,mode:'test'}};
          if(name!=='v2_account_billing')throw new Error(name);
          return {data:{id,billing_root_id:id,is_owner:true,trial_exempt:false,can_write:true,plan_code:'advanced',billing_cycle:'month',
            branch_capacity:1,subscription_status:paid?'active':'trialing',billing_current_period_end:paid?'2099-02-01':null,trial_ends_at:'2099-01-01'}};
        }};
      window.fetch=async(url,options)=>{
        const body=JSON.parse(options.body);
        if(url!=='/api/billing/checkout'||!body.resume_checkout||body.plan||body.interval||window.qa.phase!=='checkout')throw new Error('unexpected purchase');
        window.qa.phase='trial';
        return {ok:false,json:async()=>({code:'WEB_CHECKOUT_CLOSED'})};
      };
    },language);
    await page.route('**/*',route=>route.fulfill(route.request().url().endsWith('/app.js')
      ? {contentType:'text/javascript',body:js}
      : {contentType:'text/html',body:'<div id="app"></div><script src="/app.js"></script>'}));
    await page.goto('http://localhost/billing');
    await page.getByRole('button',{name:language==='en'?'Pay now':'Pagar ahora',exact:true}).first().waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/Test payments|Pagos de prueba|test cards only|únicamente tarjetas de prueba/i);
    await page.evaluate(()=>{window.qa.phase='live';window.dispatchEvent(new Event('focus'));});
    await page.getByText(/24 hours|24 horas/).first().waitFor();
    assert.equal(await page.locator('.billingTestBadge').count(),0);
    await page.evaluate(()=>{window.qa.phase='test';window.dispatchEvent(new Event('focus'));});
    await page.getByText(language==='en'?'Test subscription':'Suscripción de prueba',{exact:true}).waitFor();
    await page.getByText(/1 minute|1 minuto/).first().waitFor();
    await page.evaluate(()=>{window.qa.phase='approved';window.dispatchEvent(new Event('focus'));});
    await page.getByText(/A checkout is awaiting confirmation|Hay una contratación pendiente/).waitFor();
    const reopen=page.getByRole('button',{name:language==='en'?'Reopen pending checkout':'Reabrir pago pendiente'});
    assert.equal(await reopen.count(),0);
    await page.evaluate(()=>{window.qa.phase='checkout';window.dispatchEvent(new Event('focus'));});
    await reopen.click();
    await page.getByText(/Your previous checkout has closed|El pago anterior está cerrado/).waitFor();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>['Pay now','Pagar ahora'].includes(b.textContent)&&!b.disabled));
    assert.equal(await reopen.count(),0);
    for(const state of ['armed','pending']){
      await page.evaluate(state=>{window.qa.phase='apple-'+state;window.dispatchEvent(new Event('focus'));},state);
      await page.getByRole('heading',{name:language==='en'?'Your subscription':'Su suscripción',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:language==='en'?'Pay now':'Pagar ahora',exact:true}).count(),0);
    }
    await page.close();
  }
});

test('Stripe web checkout and portal remain outside the native stores',async t=>{
  if(process.env.UNOMESA_RUN_BROWSER_TESTS!=='1')return t.skip('Enable the opt-in browser suite');
  const playwright=require('playwright');
  const executablePath=process.env.UNOMESA_BROWSER_EXECUTABLE||playwright.chromium.executablePath();
  if(!fs.existsSync(executablePath))return t.skip('Chromium is unavailable');
  const js=await buildFixture(true);
  const browser=await playwright.chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const shell of [null,'apple','google_play']){
    const page=await browser.newPage();
    page.setDefaultTimeout(16000);
    await page.addInitScript(native=>{
      if(native)window.__unomesaStoreBilling=native;
      const id='11111111-1111-4111-8111-111111111111';
      window.qa={restaurant:id,session:{access_token:'fake',user:{id:'owner'}},language:'es',pending:false,processing:false,closed:false,requests:[],
        rpc(name){
          if(name==='v2_billing_source')return {data:{provider:'stripe',management_provider:'stripe',mode:'live',
            has_subscription:!this.pending&&!this.closed,checkout_pending:this.pending,resume_checkout:this.pending&&!this.processing,payment_pending:this.processing,source_ended:this.closed,can_checkout:this.closed}};
          if(name==='v2_plan_change_status')return {data:{pending:false,mode:'live'}};
          if(name!=='v2_account_billing')throw new Error(name);
          return {data:{id,billing_root_id:id,is_owner:true,trial_exempt:false,can_write:true,plan_code:'advanced',
            billing_cycle:'month',branch_capacity:1,subscription_status:this.pending||this.closed?'trialing':'active',
            billing_current_period_end:this.pending||this.closed?null:'2099-02-01',trial_ends_at:'2099-01-01'}};
        }};
      window.fetch=async(url,options)=>{
        const q=window.qa,b=JSON.parse(options.body);
        if(native || url!=='/api/billing/checkout/cancel' || b.restaurant_id!==id || !q.pending || q.processing) throw new Error('unexpected payment call');
        q.requests.push(b);
        if(!b.confirmed)return {ok:true,json:async()=>({provider:'stripe',attempt_id:'attempt1',plan:'basic',cycle:'month',quantity:1})};
        if(b.attempt_id!=='attempt1'||q.refuse)return {ok:false,json:async()=>({code:'STRIPE_STATE'})};
        q.pending=false;q.closed=true;
        return {ok:true,json:async()=>({provider:'stripe',closed:true,can_checkout:true})};
      };
    },shell);
    await page.route('**/*',route=>route.fulfill(route.request().url().endsWith('/app.js')
      ? {contentType:'text/javascript',body:js}
      : {contentType:'text/html',body:'<div id="app"></div><script src="/app.js"></script>'}));
    await page.goto('http://localhost/billing');
    await page.getByText(/web de UnoMesa · Stripe/).first().waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/Lemon Squeezy/);
    const cancel=page.getByRole('button',{name:'Cancelar suscripción',exact:true});
    const change=page.getByRole('button',{name:'Cancelar pago y elegir otro plan',exact:true});
    assert.equal(await change.count(),0);
    if(shell){
      assert.equal(await cancel.count(),0);
      assert.equal(await page.locator('a[href*="stripe.com"],a[href*="billing=manage"]').count(),0);
      assert.equal(await page.getByRole('button',{name:/Pagar ahora|Suscribirse/}).count(),0);
    }else{
      await cancel.waitFor();
    }
    await page.evaluate(()=>{window.qa.pending=true;window.dispatchEvent(new Event('focus'))});
    if(shell){
      await page.getByText('Compra sin confirmar',{exact:true}).first().waitFor();
      assert.equal(await change.count(),0);
      assert.equal(await page.getByRole('button',{name:/Pagar ahora|Suscribirse|Reabrir pago pendiente/}).count(),0);
      assert.equal(await page.locator('a[href*="stripe.com"]').count(),0);
    }else{
      await page.getByRole('button',{name:'Reabrir pago pendiente'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Pagar ahora',disabled:false}).count(),0);
      await change.click();
      const dialog=page.getByRole('dialog'),confirm=dialog.getByRole('button',{name:'Cerrar enlace y elegir plan'});
      await dialog.getByText('Basic · Mensual').waitFor();
      await dialog.getByRole('button',{name:'Volver'}).click();
      assert.deepEqual(await page.evaluate(()=>qa.requests.map(b=>b.confirmed)),[false]);
      await page.evaluate(()=>qa.refuse=true);
      await change.click();await confirm.click();
      await page.getByText(/No pudimos confirmar el cierre/).waitFor();
      assert.equal(await page.getByRole('button',{name:'Pagar ahora',disabled:false}).count(),0);
      await page.evaluate(()=>{qa.refuse=false;qa.processing=true;window.dispatchEvent(new Event('focus'))});
      await change.waitFor({state:'hidden'});
      assert.equal(await page.getByRole('button',{name:'Reabrir pago pendiente'}).count(),0);
      await page.evaluate(()=>{qa.processing=false;window.dispatchEvent(new Event('focus'))});
      await change.click();await confirm.click();
      await page.getByText(/El enlace de pago se cerró/).waitFor();
      await change.waitFor({state:'hidden'});
      await page.locator('.planGrid article').first().getByRole('button',{name:'Pagar ahora',disabled:false}).waitFor();
      assert.deepEqual(await page.evaluate(()=>qa.requests.map(b=>b.confirmed)),[false,false,true,false,true]);
    }
    await page.close();
  }
});
