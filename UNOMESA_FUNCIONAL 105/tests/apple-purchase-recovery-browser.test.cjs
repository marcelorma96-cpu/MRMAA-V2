const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const appRoot = path.resolve(__dirname, '..');
const receipt = '100000000000081';

async function buildFixture(fullBilling=false) {
  const boundary = {
    '@/lib/supabase': 'export const supabase = {rpc:(...args)=>window.qa.rpc(...args), auth:{getSession:async()=>({data:{session:window.qa.session}})}};',
    './app-preferences': "export const useAppPreferences = () => ({language:'en',t:value=>value}); export const confirmApp=()=>true;",
  };
  if(fullBilling) boundary['@/lib/billing-navigation'] = "export const BILLING_RETURN_EVENT='unomesa:billing-return', BILLING_RETURN_CHANNEL='billing-return', reserveBillingWindow=()=>null, openBilling=async()=> 'tab';";
  const {outputFiles} = await require('esbuild').build({
    stdin:{contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      ${fullBilling?"import {BillingPanel} from '@/components/billing-panel';":"import {BillingRouter} from '@/components/store-billing-panel';"}
      const root = createRoot(document.getElementById('app'));
      window.qa.open = (restaurantId) => root.render(${fullBilling?'<BillingPanel restaurantId={restaurantId}/>':'<BillingRouter restaurantId={restaurantId} Lemon={()=>null}/>'});
      window.qa.open(window.qa.restaurant);
    `,resolveDir:appRoot,loader:'tsx'},
    absWorkingDir:appRoot, bundle:true, write:false, outfile:'billing-fixture.js', platform:'browser', jsx:'automatic',
    define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_MRMAA_PUBLIC_SIGNUP':'"true"','process.env.NEXT_PUBLIC_LEMON_SQUEEZY_MODE':'"live"'},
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
function installBoundaries({mode, failures, restoreFails, finishFails, foreign, malformed, extraOld, requireSync, otherRestoredReceipt, initialCurrent, receipt}) {
  const restaurant = '11111111-1111-4111-8111-111111111111';
  const accountToken = '22222222-2222-4222-8222-222222222222';
  const attempt = '33333333-3333-4333-8333-333333333333';
  const user = {id:'44444444-4444-4444-8444-444444444444'};
  const session = {user, access_token:'synthetic-session'};
  const trial = {
    billing_root_id:restaurant,is_owner:true,trial_exempt:false,can_write:true,plan_code:'advanced',
    branch_capacity:1,billing_cycle:'month',subscription_status:'trialing',
    trial_ends_at:'2099-03-01T00:00:00Z',billing_current_period_end:null,
  };
  const previous=window.sessionStorage.getItem('fixture-next-page-failures');
  const qa = window.qa = {mode, failures:previous===null?failures:Number(previous), restoreFails, foreign, current:initialCurrent?receipt:null, calls:[], session, restaurant,
    rpc(name,args){
      return {data:name==='v2_account_billing'?{...trial,billing_root_id:args.p_restaurant}:{provider:null,mode:null,can_checkout:true}};
    },
  };
  const productId = 'com.unomesa.intermediate.month';
  const proof = () => ({verified:true, provider:'apple', mode, originalTransactionId:receipt, productId,
    plan:'intermediate', cycle:'month', branches:1, cancel_at_period_end:false, can_checkout:false,
    status:'active',ends_at:'2099-01-01T00:00:00Z'});
  window.__unomesaStoreBilling='apple';
  window.__unomesaAppleCurrentPurchase=1;
  window.webkit={messageHandlers:{unomesa:{postMessage(request){
    qa.calls.push({source:'native', ...request});
    let result={};
    switch(request.action) {
      case 'catalog': result={products:request.products.map(p=>({...p,price:'$45.00'}))};break;
      case 'current': if (qa.current && request.accountToken===accountToken) result={reference:qa.current,unfinished:true};break;
      case 'purchase': result={purchases:[{reference:receipt}]};break;
      case 'finish': if(finishFails) result={error:'Acknowledgement interrupted',errorCode:'STORE_TIMEOUT'};break;
      case 'restore':
        if(!qa.restoreFails)qa.synced=true;
        result=qa.restoreFails ? {error:'Store sync unavailable',errorCode:'STORE_OPERATION_FAILED'}
          : {purchases:otherRestoredReceipt?[{reference:'100000000000090'}]:extraOld?[{reference:receipt},{reference:'100000000000079'}]:[{reference:receipt}]};break;
    }
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent('unomesa:store-result',{detail:{...result,requestId:request.requestId}})));
  }}}};
  window.fetch=async(url,options)=>{
    if (url!=='/api/billing/store') throw new Error('Unexpected request '+url);
    const body=JSON.parse(options.body);qa.calls.push({source:'server',auth:options.headers.Authorization,...body});
    let payload,status=200;
    switch(body.action){
      case 'identity': payload={accountToken};break;
      case 'prepare': payload={accountToken,attempt,productId};break;
      case 'release_intent':payload={released:true};break;
      case 'status':
      case 'verify':
        if(otherRestoredReceipt&&body.reference==='100000000000090'){payload={...proof(),originalTransactionId:'100000000000090',productId:'com.unomesa.basic.month',plan:'basic'};break;}
        if(body.reference==='100000000000079'&&extraOld){status=503;payload={code:'STORE_UNAVAILABLE'};break;}
        if(body.reference!==receipt) throw new Error('Unexpected purchase reference');
        if(qa.foreign){status=409;payload={code:'STORE_ACCOUNT_MISMATCH',error:'UM-AP-TOKEN'};}
        else if(requireSync&&!qa.synced){status=503;payload={code:'STORE_UNAVAILABLE'};}
        else if(qa.failures-->0){status=503;payload={code:'STORE_APPLE_SYNC_PENDING'};}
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

  async function withPanel(options, callback) {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
    page.setDefaultTimeout(6000);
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
      await page.getByText('Free trial',{exact:true}).waitFor();
      await callback(page);
      assert.deepEqual(errors,[]);
    }catch(error){
      throw new Error('DOM: '+(await page.locator('body').innerText()).slice(0,1000)+'; browser errors: '+JSON.stringify(errors),{cause:error});
    }finally{await page.close();}
  }

  const subscribe=page=>page.locator('article').filter({has:page.getByRole('heading',{name:'Intermediate'})}).getByRole('button');
  const calls=(page,action)=>page.evaluate(action=>window.qa.calls.filter(c=>c.action===action),action);
  async function expectActive(page){
    await page.getByText('Active',{exact:true}).waitFor({timeout:15_000});
    assert.equal(await page.getByText('Free trial',{exact:true}).count(),0);
    assert.equal(await page.getByText('Intermediate',{exact:true}).count(),2);
    assert.equal(await subscribe(page).isDisabled(),true);
    assert.equal(await page.getByRole('alert').count(),0);
  }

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
  await t.test('a delayed verification can be retried without purchasing twice',async()=>{
    await withPanel({failures:99},async page=>{
      await subscribe(page).click();
      const recheck=page.getByRole('button',{name:/check purchase|verify purchase|retry verification/i});
      await recheck.waitFor({timeout:15_000});
      await page.waitForFunction(()=>!document.querySelector('section[aria-busy="true"]'),null,{timeout:15_000});
      assert.equal(await subscribe(page).isDisabled(),true);
      assert.equal((await calls(page,'finish')).length,0);
      const firstBatch=await calls(page,'verify');
      assert.ok(firstBatch.length>=2&&firstBatch.length<=4);
      await page.evaluate(()=>{window.qa.failures=0;});
      await recheck.click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,1);
      assert.equal((await calls(page,'prepare')).length,1);
      const proofs=[...await calls(page,'verify'),...await calls(page,'status')];
      assert.deepEqual([...new Set(proofs.map(c=>c.reference))],[receipt]);
    });
  });
  await t.test('Restore syncs StoreKit while a TestFlight purchase is awaiting verification and retries the original attempt',async()=>{
    await withPanel({requireSync:true},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').filter({hasText:/restore purchases/i}).waitFor();
      await page.getByText('Free trial',{exact:true}).waitFor();
      await page.getByText('Verifying your Intermediate purchase.').waitFor();
      await page.getByRole('button',{name:'Restore purchases'}).click();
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
  await t.test('the initial scoped receipt lookup shows its diagnostic and can recover on Retry without a purchase',async()=>{
    await withPanel({initialCurrent:true,foreign:true},async page=>{
      await page.getByRole('status').filter({hasText:/another UnoMesa account.*UM-AP-TOKEN/i}).waitFor();
      await page.evaluate(()=>{window.qa.foreign=false;});
      await page.getByRole('button',{name:'Retry',exact:true}).click();
      await expectActive(page);
      assert.equal((await calls(page,'purchase')).length,0);
      assert.equal((await calls(page,'prepare')).length,0);
    });
  });
  await t.test('restoring another valid transaction keeps the original unverified receipt and checkout stays blocked',async()=>{
    await withPanel({otherRestoredReceipt:true,failures:99},async page=>{
      await subscribe(page).click();
      await page.getByRole('alert').waitFor();
      await page.getByRole('button',{name:'Restore purchases'}).click();
      await page.getByText('Active',{exact:true}).waitFor();
      await page.getByRole('alert').waitFor();
      await page.getByText('Verifying your Intermediate purchase.').waitFor();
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
      await page.getByRole('button',{name:'Restore purchases'}).click();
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
      await page.getByRole('button',{name:'Restore purchases'}).click();
      if(foreign){
        await page.getByRole('alert').filter({hasText:/another UnoMesa account.*UM-AP-TOKEN/i}).waitFor();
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

test('website keeps Apple billing while paid, verifies expiry, then offers its own checkout for the same restaurant',async t=>{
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
        const active=this.phase==='paid'||this.phase==='web';
        if(name==='v2_billing_source')return {data:{provider:web?'lemon_squeezy':'apple',mode:'live',can_checkout:!active,
          can_switch_provider:this.phase==='ended',previous_provider:web?'apple':null,
          checkout_pending:this.phase==='hold',has_subscription:this.phase!=='hold'}};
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
      if(url==='/api/billing/checkout'){qa.phase='hold';return {ok:true,json:async()=>({url:'https://pay.example.test'})};}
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
  await page.getByRole('heading',{name:'Subscribe on the website'}).waitFor().catch(async error=>{throw new Error(JSON.stringify(await page.evaluate(()=>({phase:window.qa.phase,calls:window.qa.calls,text:document.body.innerText})))+' '+errors.join(' / '),{cause:error});});
  await page.getByText('Subscription ended',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Pay now'}).first().click();
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.getByText(/A checkout is awaiting confirmation/).waitFor();
  assert.equal(await page.locator('button:enabled').filter({hasText:'Pay now'}).count(),0);
  await page.evaluate(()=>{window.qa.phase='web';window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('unomesa:billing-return'));});
  await page.getByText('Purchased through: UnoMesa website · Lemon Squeezy',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Manage with Apple'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.qa.calls.map(c=>c.url)),['/api/billing/refresh','/api/billing/checkout']);
  assert.deepEqual(errors,[]);
});
