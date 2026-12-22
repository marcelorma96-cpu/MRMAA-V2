const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// Execute HomeContent's real hooks and retry/timeout flow in React. Only its
// transport and leaf screens are fixtures; no production services are called.
async function setup(t, initial = {}) {
  const root = process.env.UNOMESA_AUTH_TEST_ROOT || path.resolve(__dirname, '..');
  const requireApp = Module.createRequire(path.join(root, 'package.json'));
  let esbuild, ts, JSDOM;
  try { esbuild = requireApp('esbuild'); ts = requireApp('typescript'); ({ JSDOM } = require(process.env.UNOMESA_JSDOM_MODULE || 'jsdom')); }
  catch { t.skip('Requires esbuild and jsdom; UNOMESA_JSDOM_MODULE may select an installed module'); return; }
  const source = fs.readFileSync(path.join(root, 'components/home-entry.tsx'), 'utf8');
  const parsed = ts.createSourceFile('home-entry.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declaration = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'HomeContent');
  assert.ok(declaration, 'HomeContent must be tested directly');
  const restricted = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'RestrictedAccount');
  assert.ok(restricted, 'Test the restricted screen together with the commercial access gate');
  const accessHook = ts.createSourceFile('use-apple-session-access.ts', fs.readFileSync(path.join(root, 'components/use-apple-session-access.ts'),'utf8'),ts.ScriptTarget.Latest,true);
  const hook = accessHook.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'useAppleSessionAccess');
  assert.ok(hook);
  const dashboard = ts.createSourceFile('dashboard.tsx', fs.readFileSync(path.join(root,'components/dashboard.tsx'),'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const dashboardComponent = dashboard.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'DashboardContent');
  const purchaseNavigation = dashboardComponent.body.statements.find(statement => ts.isExpressionStatement(statement) &&
    ts.isCallExpression(statement.expression) && statement.expression.expression.getText(dashboard) === 'useEffect' &&
    statement.expression.arguments[1]?.getText(dashboard) === '[onReservationsAfterPurchase]');
  assert.ok(purchaseNavigation, 'exercise the real dashboard purchase navigation in the fixture');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-startup-'));
  const fixture = path.join(temp, 'fixture.tsx');
  fs.writeFileSync(fixture, `
import React,{useState,useEffect,useRef,useCallback} from 'react';
import {PLANS} from '${path.join(root, 'lib/plans.ts')}';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {runSessionVerification,sessionTokenId,SESSION_VERIFICATION_TIMEOUT} from '${path.join(root, 'lib/session-verification.ts')}';
import {boundedRead,isTransientReadError,ReadTimeoutError} from '${path.join(root, 'lib/initial-read.ts')}';
const state:any = {online:true, social:false, profileError:null, profileCalls:0, initMode:'ok', sessionMode:'ok', supportMode:'ok', accountMode:'ok', heldInit:[], heldAccounts:[], heldStore:[], heldSessions:[], billingMounts:0, initCalls:0, sessionCalls:0, supportCalls:0, accountCalls:0, mounts:0, unmounts:0, logouts:0, ...${JSON.stringify(initial)}};
Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>state.online});
function makeSession(id:string){return {user:{id},access_token:'e.'+btoa(JSON.stringify({session_id:'login-'+id}))+'.signed'}}
let session:any=makeSession('fixture-user');
const account = {restaurantId:'fixture-restaurant',restaurantName:'Ready restaurant',trialExempt:true,canWrite:true,isOwner:true,planCode:'advanced',trialEndsAt:'2099-01-01',paidUntil:null,graceEndsAt:null};
const listeners = new Set<any>();
let initializeResult:Promise<any>|undefined;
const supabase = {
 auth:{
  initialize(){state.initCalls++;if(!initializeResult)initializeResult=state.initMode==='hold'?new Promise(resolve=>state.heldInit.push(resolve)):Promise.resolve(state.initMode==='fail'?{error:{name:'AuthRetryableFetchError',status:503}}:{error:null});return initializeResult},
  async getSession(){state.sessionCalls++;if(state.holdAppleSession && state.accountCalls>0)return new Promise(resolve=>state.heldSessions.push(resolve));return state.sessionMode==='fail'?{data:{session:null},error:{name:'AuthRetryableFetchError',status:503}}:{data:{session},error:null}},
  onAuthStateChange(fn:any){listeners.add(fn);return {data:{subscription:{unsubscribe:()=>listeners.delete(fn)}}}}
 },
 rpc(name:string){if(name!=='v2_is_support_agent')throw Error('Unexpected RPC '+name);state.supportCalls++;const pending:any=Promise.resolve(state.supportMode==='fail'?{data:null,error:{status:503},status:503}:state.supportMode==='forbidden'?{data:null,error:{status:403},status:403}:{data:false,error:null,status:200});pending.abortSignal=()=>pending;return pending;}
};
async function readVerifiedAccount(_client:any,_user:string,_branch?:string,_signal?:AbortSignal){state.accountCalls++;if(state.accountMode==='hold')return new Promise(resolve=>state.heldAccounts.push(resolve));return {...account,...state.accounts?.[_user],...(_branch?{restaurantId:_branch,restaurantName:_branch}:{})}}
class AccountAccessError extends Error {constructor(public kind:string,message:string){super(message)}}
const LOAD_RETRY_MESSAGE='fixture transient failure';
const isInvalidSessionError=()=>false,enabledSocialProvider=()=>state.social,hasOAuthMethod=()=>state.social;
const googleProfileRequest=async()=>{state.profileCalls++;if(state.profileError)throw Object.assign(new Error(state.profileError.code||'GOOGLE_UNAVAILABLE'),state.profileError);return {state:'ready'}},clearGoogleRegistrationIntent=()=>{},rememberBranch=()=>{};
const isAppMode=()=>true,sessionActivityStorage=()=>sessionStorage,remainingIdleTime=()=>2592000000;
const ACTIVITY_KEY='fixture-activity',ACTIVITY_EVENT='fixture-activity-event',APP_IDLE_LIMIT=2592000000,INACTIVITY_LIMIT_MS=2592000000;
const supportsAppleStoreState=()=>state.nativeApple===true;
const supportsAppleDeviceProof=()=>state.nativeApple===true;
const storeErrorCode=(e:any)=>e.code;
const readAppleStoreState=async({restaurantId,signal,syncDevice}:any)=>{ state.deviceReads=(state.deviceReads||0)+1;if(syncDevice)state.deviceSyncs=(state.deviceSyncs||0)+1;signal.throwIfAborted();state.proofRoot=restaurantId;if(state.holdStore)return new Promise(resolve=>state.heldStore.push(resolve));if(state.storeError)throw state.storeError;return state.sandbox||null; };
${hook.getText(accessHook).replace(/^export /,'')}
const PUBLIC_SIGNUP_ENABLED=false,confirmDiscardChanges=()=>true,userMessage=(message:any)=>String(message),clearLoginOpening=()=>{};
const signOutCurrentSession=async()=>{state.logouts++;for(const fn of listeners)fn('SIGNED_OUT',null)};
const AccessLoading=({text}:{text:string})=><main role="status" data-testid="loading">{text}</main>;
const AccessForm=()=> <main data-testid="login">Login</main>;
const SessionConnectionDialog=({children,preserveScreen}:{children:any,preserveScreen?:boolean})=>createPortal(<section data-testid="suspended" data-preserve-screen={String(!!preserveScreen)}>{preserveScreen?'Showing the last loaded information':children}</section>,document.body);
const BranchSwitcher=({onSwitch}:{onSwitch:(id:string)=>void})=><nav><button data-testid="branch-b" onClick={()=>onSwitch('branch-b')}>B</button><button data-testid="branch-c" onClick={()=>onSwitch('branch-c')}>C</button></nav>,SignedInOpening=()=>null;
// This fixture extracts RestrictedAccount without its imports. Keep both leaf
// controls mounted just as on the real restricted screen.
const IOSAccessGuide=()=>state.nativeApple?<button data-testid="access-guide">Features and access</button>:null;
const AccountDeletionLink=()=> <button data-testid="request-deletion">Request account deletion</button>;
const SetInvitedPassword=()=>null,GoogleRegistration=()=>null,SupportWorkspace=()=>null,BrandLogo=()=>null,SecurityCenter=()=>null;
const useAppPreferences=()=>({language:state.language||'en'});
const invalidateAppleStoreState=()=>{};
function BillingPanel({appleEntry}:any){
 const mounted=useRef(false);
 useEffect(()=>{state.billingMounts++;mounted.current=true;return()=>{mounted.current=false}},[]);
 function openSheet(){state.returnFromSheet=()=>{if(mounted.current)state.processedSheet=true};}
 return <section data-testid="billing-panel" data-entry={appleEntry}><button data-testid="open-sheet" onClick={openSheet}>Subscribe</button></section>;
}
const ExpiryBanner=({endsAt}:{endsAt:string})=><aside data-testid="expiry-banner" data-end={endsAt}/>;
const BranchReadOnlyNotice=()=>null,TrialBanner=()=> <aside data-testid="trial-notice"/>,PublicLanguage=({children}:{children:any})=>children,Landing=()=>null;
function Dashboard({initialRestaurantName,branchSelector,onReservationsAfterPurchase,planCode,readOnly}:any){
 const [draft,setDraft]=useState('');
 const [tab,setTab]=useState('settings'),[reservationView,setReservationViewRequest]=useState({view:'floor',sequence:0});
 const [,setFocusedReservationId]=useState(null),[,setFocusedReservationDate]=useState(null);
 ${purchaseNavigation.getText(dashboard)}
 useEffect(()=>{state.mounts++;return()=>{state.unmounts++}},[]);
 return <main data-testid="dashboard" data-plan={planCode} data-readonly={String(!!readOnly)} data-tab={tab} data-view={reservationView.view}>{branchSelector}<h1>{initialRestaurantName}</h1><button data-testid="settings" onClick={()=>setTab('settings')}>Settings</button><input aria-label="Unsaved quotation" value={draft} onChange={event=>setDraft(event.target.value)}/></main>;
}
${source.slice(restricted.getStart(parsed), restricted.end)}
${source.slice(declaration.getStart(parsed), declaration.end)}
(window as any).qa={state,account,user(id:string|null){session=id?makeSession(id):null;for(const fn of listeners)fn(id?'SIGNED_IN':'SIGNED_OUT',session)},connection(online:boolean){state.online=online;window.dispatchEvent(new Event(online?'online':'offline'))},refresh(){window.dispatchEvent(new Event('mrmaa:billing-updated'))},focus(){window.dispatchEvent(new Event('focus'))},releaseInit(){for(const resolve of state.heldInit.splice(0))resolve({error:null})},releaseAccounts(name='Late restaurant'){for(const resolve of state.heldAccounts.splice(0))resolve({...account,restaurantName:name})}};
const appRoot=createRoot(document.getElementById('root')!);(window as any).qa.unmount=()=>appRoot.unmount();appRoot.render(<HomeContent/>);
`);
  const result = await esbuild.build({entryPoints:[fixture],bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',nodePaths:[path.join(root,'node_modules')],define:{'process.env.NEXT_PUBLIC_MRMAA_PUBLIC_SIGNUP':'undefined','process.env.NODE_ENV':'"development"'},logLevel:'silent'});
  const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', {url:'https://fixture.invalid/mobile'+(initial.query||''),pretendToBeVisual:true,runScripts:'outside-only'});
  const w=dom.window, timers=new Map(), errors=[];
  let nextTimer=100000;
  const originalTimeout=w.setTimeout.bind(w),originalClear=w.clearTimeout.bind(w);
  w.setTimeout=(fn,delay=0,...args)=>{if(delay===0)return originalTimeout(fn,delay,...args);const id=++nextTimer;timers.set(id,{fn:()=>fn(...args),delay});return id};
  w.clearTimeout=id=>timers.has(id)?timers.delete(id):originalClear(id);
  w.scrollTo=()=>{};
  w.addEventListener('error',event=>errors.push(event.error?.message||event.message));
  w.eval(result.outputFiles[0].text);
  const settle=()=>new Promise(resolve=>setTimeout(resolve,20));
  const waitFor=async(check,label)=>{for(let i=0;i<100;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,5))}throw Error('Timed out: '+label+'; '+w.document.body.textContent+'; timers='+JSON.stringify([...timers.values()].map(x=>x.delay)))};
  t.after(()=>{w.qa?.unmount();w.close();fs.rmSync(temp,{recursive:true,force:true});assert.deepEqual(errors,[])});
  return {
    w,state:w.qa.state,timers,settle,waitFor,
    loading:()=>w.document.querySelector('[data-testid="loading"]'),
    dashboard:()=>w.document.querySelector('[data-testid="dashboard"]'),
    suspended:()=>w.document.querySelector('[data-testid="suspended"]'),
    fire(delay){const pair=[...timers].find(([,timer])=>timer.delay===delay);assert.ok(pair,'Missing timer '+delay);timers.delete(pair[0]);pair[1].fn()},
    delays:()=>[...timers.values()].map(timer=>timer.delay)
  };
}

test('cached initialization failure retries the current session and recovers without opening login',async t=>{
 const h=await setup(t,{initMode:'fail',sessionMode:'fail'});if(!h)return;
 await h.waitFor(()=>h.delays().includes(3000),'Auth retry scheduled');
 assert.ok(h.loading());assert.equal(h.dashboard(),null);assert.equal(h.w.document.querySelector('[data-testid="login"]'),null);
 assert.doesNotMatch(h.w.document.body.textContent,/fixture transient failure|servidor|Reintentar/);
 h.fire(3000);
 await h.waitFor(()=>h.state.sessionCalls===1&&h.delays().includes(3000),'session transport retry scheduled');
 assert.ok(h.loading());assert.equal(h.dashboard(),null);
 assert.equal(h.state.initCalls,1,'the SDK caches initialize errors; retries must use getSession');
 h.state.sessionMode='ok';h.fire(3000);
 await h.waitFor(()=>h.dashboard()&&h.state.mounts===1,'automatic Auth recovery');
 assert.equal(h.state.initCalls,1);assert.equal(h.state.sessionCalls,2);assert.equal(h.state.logouts,0);assert.equal(h.loading(),null);
});

test('a stalled Auth restore retries after its timeout and discards the old completion',async t=>{
 const h=await setup(t,{initMode:'hold'});if(!h)return;
 await h.waitFor(()=>h.state.heldInit.length===1&&h.delays().includes(30000),'Auth restore pending');
 h.fire(30000);await h.waitFor(()=>h.delays().includes(3000),'timed-out Auth retry scheduled');
 h.w.qa.releaseInit();await h.settle();
 assert.ok(h.loading());assert.equal(h.dashboard(),null);assert.equal(h.state.accountCalls,0);
 h.fire(3000);
 await h.waitFor(()=>h.dashboard(),'fresh Auth retry succeeds using the cached initialization promise');
 assert.equal(h.state.initCalls,2);assert.equal(h.state.logouts,0);
});

test('account failure retries only after completion and ignores a late timed-out response',async t=>{
 const h=await setup(t,{supportMode:'fail'});if(!h)return;
 await h.waitFor(()=>h.delays().includes(3000),'account retry scheduled');
 assert.ok(h.loading());assert.equal(h.dashboard(),null);
 h.state.supportMode='ok';h.state.accountMode='hold';h.fire(3000);
 await h.waitFor(()=>h.state.heldAccounts.length===1,'account request pending');
 h.w.qa.focus();h.w.qa.focus();await h.settle();
 assert.equal(h.state.accountCalls,1,'focus bursts cannot overlap the pending account read');
 assert.equal(h.delays().includes(3000),false,'backoff starts after completion');
 h.fire(30000);await h.waitFor(()=>h.delays().includes(3000),'timed-out read scheduled for retry');
 h.w.qa.releaseAccounts();await h.settle();
 assert.equal(h.dashboard(),null,'late result from a timed-out read cannot open the dashboard');
 h.state.accountMode='ok';h.fire(3000);
 await h.waitFor(()=>h.dashboard(),'next account attempt succeeds');
 assert.equal(h.dashboard().querySelector('h1').textContent,'Ready restaurant');assert.equal(h.state.logouts,0);
});

test('background account recovery keeps the dashboard visible and unsaved form mounted while paused',async t=>{
 const h=await setup(t);if(!h)return;
 await h.waitFor(()=>h.dashboard()&&h.state.mounts===1,'first dashboard');
 const input=h.w.document.querySelector('[aria-label="Unsaved quotation"]');
 Object.getOwnPropertyDescriptor(h.w.HTMLInputElement.prototype,'value').set.call(input,'Unsaved menu and deposit');
 input.dispatchEvent(new h.w.Event('input',{bubbles:true}));await h.settle();
 h.state.supportMode='fail';h.w.qa.refresh();
 await h.waitFor(()=>h.suspended()&&h.delays().includes(3000),'background suspension');
 assert.equal(h.w.document.querySelector('[aria-label="Unsaved quotation"]'),input);assert.equal(h.state.unmounts,0);
 h.state.supportMode='ok';h.state.accountMode='hold';h.fire(3000);
 await h.waitFor(()=>h.state.heldAccounts.length===1,'background retry pending');
 assert.ok(h.suspended(),'pause remains throughout the retry');
 assert.equal(h.suspended().dataset.preserveScreen,'true');assert.equal(h.loading(),null);
 h.w.qa.releaseAccounts('Fresh restaurant');
 await h.waitFor(()=>!h.suspended(),'background recovery complete');
 assert.equal(h.w.document.querySelector('[aria-label="Unsaved quotation"]'),input);assert.equal(input.value,'Unsaved menu and deposit');
 assert.equal(h.state.mounts,1);assert.equal(h.state.unmounts,0);assert.equal(h.dashboard().querySelector('h1').textContent,'Fresh restaurant');
});


test('temporary social profile failure keeps loading and recovers automatically',async t=>{
 const h=await setup(t,{social:true,profileError:{code:'GOOGLE_UNAVAILABLE',status:503}});if(!h)return;
 await h.waitFor(()=>h.delays().includes(3000),'profile retry scheduled');
 assert.ok(h.loading());assert.equal(h.dashboard(),null);assert.equal(h.state.logouts,0);
 h.state.profileError=null;h.fire(3000);
 await h.waitFor(()=>h.dashboard(),'social profile recovery');
 assert.equal(h.state.profileCalls,2);assert.equal(h.state.logouts,0);
});

test('social profile permission or malformed responses offer retry without automatic loops or sign-out',async t=>{
 for(const profileError of [{code:'GOOGLE_SECURITY',status:403},{code:'GOOGLE_RESPONSE_INVALID',status:200},{code:'GOOGLE_UNAVAILABLE',status:403}]){
  const h=await setup(t,{social:true,profileError});if(!h)return;
  await h.waitFor(()=>h.w.document.querySelector('[role="alert"]'),'actionable profile error');
  assert.equal(h.dashboard(),null);assert.equal(h.loading(),null);assert.equal(h.state.logouts,0);
  assert.equal(h.delays().includes(3000),false);assert.equal(h.state.profileCalls,1);
  const retry=[...h.w.document.querySelectorAll('button')].find(el=>el.textContent==='Reintentar');
  assert.ok(retry);
  h.state.profileError=null;retry.click();
  await h.waitFor(()=>h.dashboard(),'manual profile recovery');
  assert.equal(h.state.profileCalls,2);assert.equal(h.state.logouts,0);
 }
});

test('an explicitly invalid social profile session returns to login',async t=>{
 const h=await setup(t,{social:true,profileError:{code:'GOOGLE_SESSION',status:401}});if(!h)return;
 await h.waitFor(()=>h.w.document.querySelector('[data-testid="login"]'),'invalid social session returns to login');
 assert.equal(h.state.logouts,1);assert.equal(h.dashboard(),null);assert.equal(h.delays().includes(3000),false);
});


test('known offline account refresh pauses reads and recovers without replacing the existing screen',async t=>{
 const h=await setup(t);if(!h)return;
 await h.waitFor(()=>h.dashboard()&&h.state.mounts===1,'ready dashboard');
 const dashboard=h.dashboard(),calls=h.state.supportCalls;
 h.w.qa.connection(false);h.w.qa.refresh();await h.waitFor(()=>h.suspended(),'offline account pause');
 assert.equal(h.state.supportCalls,calls);assert.equal(h.dashboard(),dashboard);assert.equal(h.suspended().dataset.preserveScreen,'true');assert.equal(h.loading(),null);
 h.w.qa.focus();await h.settle();assert.equal(h.state.supportCalls,calls);
 h.w.qa.connection(true);await h.waitFor(()=>!h.suspended(),'account reverified online');
 assert.equal(h.dashboard(),dashboard);assert.equal(h.state.mounts,1);assert.equal(h.state.unmounts,0);assert.ok(h.state.supportCalls>calls);
});

test('initial offline account load waits without mounting private content',async t=>{
 const h=await setup(t,{online:false});if(!h)return;
 await h.waitFor(()=>h.delays().includes(3000),'offline retry waiting');
 assert.ok(h.loading());assert.equal(h.dashboard(),null);assert.equal(h.state.supportCalls,0);
 h.fire(3000);await h.settle();assert.equal(h.state.supportCalls,0);
 h.w.qa.connection(true);await h.waitFor(()=>h.dashboard()&&h.state.mounts===1,'online initial verification');
 assert.equal(h.state.mounts,1);
});

test('a received account permission error keeps the opaque error screen over prior content',async t=>{
 const h=await setup(t);if(!h)return;
 await h.waitFor(()=>h.dashboard()&&h.state.mounts===1,'ready dashboard');await h.settle();h.state.supportMode='forbidden';h.w.qa.refresh();
 await h.waitFor(()=>h.suspended(),'permission error pause');
 assert.equal(h.suspended().dataset.preserveScreen,'false');assert.match(h.suspended().textContent,/No se pudo completar la carga/);assert.equal(h.delays().includes(3000),false);
});

test('switching users clears the previous dashboard and ignores its late account response',async t=>{
 const h=await setup(t,{accounts:{'second-user':{restaurantId:'second-restaurant',restaurantName:'Second business'}}});if(!h)return;
 await h.waitFor(()=>h.dashboard(),'first account');
 const first=h.dashboard(),input=first.querySelector('input');
 Object.getOwnPropertyDescriptor(h.w.HTMLInputElement.prototype,'value').set.call(input,'First business private draft');
 input.dispatchEvent(new h.w.Event('input',{bubbles:true}));await h.settle();
 h.state.accountMode='hold';h.w.qa.refresh();await h.waitFor(()=>h.state.heldAccounts.length===1,'first account request pending');
 h.state.accountMode='ok';h.w.qa.user('second-user');
 await h.waitFor(()=>h.dashboard()?.querySelector('h1').textContent==='Second business' && h.state.mounts===2,'second account mounted');
 assert.notEqual(h.dashboard(),first);assert.equal(h.dashboard().querySelector('input').value,'');
 assert.equal(h.state.mounts,2);assert.equal(h.state.unmounts,1);
 h.w.qa.releaseAccounts('First business late response');await h.settle();
 assert.equal(h.dashboard().querySelector('h1').textContent,'Second business');
 assert.doesNotMatch(h.w.document.body.textContent,/First business/);
});

test('an earlier branch request cannot replace the latest selection or restore its draft',async t=>{
 const h=await setup(t);if(!h)return;
 await h.waitFor(()=>h.dashboard(),'first branch');
 const first=h.dashboard(),input=first.querySelector('input');
 Object.getOwnPropertyDescriptor(h.w.HTMLInputElement.prototype,'value').set.call(input,'Branch A private draft');
 input.dispatchEvent(new h.w.Event('input',{bubbles:true}));await h.settle();
 h.state.accountMode='hold';h.w.document.querySelector('[data-testid="branch-b"]').click();
 await h.waitFor(()=>h.state.heldAccounts.length===1,'branch B request pending');
 h.state.accountMode='ok';h.w.document.querySelector('[data-testid="branch-c"]').click();
 await h.waitFor(()=>h.dashboard()?.querySelector('h1').textContent==='branch-c' && h.state.mounts===2,'branch C mounted');
 assert.notEqual(h.dashboard(),first);assert.equal(h.dashboard().querySelector('input').value,'');assert.equal(h.state.mounts,2);assert.equal(h.state.unmounts,1);
 h.state.heldAccounts.shift()({...h.w.qa.account,restaurantId:'branch-b',restaurantName:'Branch B private data'});
 await h.settle();assert.equal(h.dashboard().querySelector('h1').textContent,'branch-c');
 assert.doesNotMatch(h.w.document.body.textContent,/Branch B private data/);
});

test('sign-out prevents a previously authorized account response from reopening private content',async t=>{
 const h=await setup(t);if(!h)return;
 await h.waitFor(()=>h.dashboard(),'authorized dashboard');await h.settle();
 h.state.accountMode='hold';h.w.qa.refresh();await h.waitFor(()=>h.state.heldAccounts.length===1,'account request pending');
 h.w.qa.user(null);await h.waitFor(()=>h.w.document.querySelector('[data-testid="login"]'),'signed out');
 h.w.qa.releaseAccounts('Private data after logout');await h.settle();
 assert.equal(h.dashboard(),null);assert.ok(h.w.document.querySelector('[data-testid="login"]'));
 assert.doesNotMatch(h.w.document.body.textContent,/Private data after logout/);
});

test('a paid TestFlight owner opens the operational reservations screen only after the matching lease and database permissions',async t=>{
 const expired={canWrite:false,isOwner:true,trialExempt:false,accessStatus:'expired',paidUntil:'2000-01-01'};
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':expired}});if(!h)return;
 await h.waitFor(()=>h.state.deviceReads===1,'initial native observer and expired commercial membership');await h.settle();
 const end=new Date(Date.now()+120000).toISOString();
 h.state.sandbox={verified:true,provider:'apple',mode:'test',status:'active',plan:'intermediate',ends_at:end,sandboxAccessUntil:end};
 const purchased=()=>h.w.dispatchEvent(new h.w.CustomEvent('unomesa:subscription-purchased',{detail:{restaurantId:'fixture-restaurant',ownerId:'fixture-user',provider:'apple',mode:'test'}}));
 purchased();await h.settle();assert.equal(h.dashboard(),null,'store information alone cannot authorize data');
 h.state.accounts['fixture-user']={...expired,canWrite:true,accessStatus:'active',subscriptionStatus:'active',planCode:'intermediate',paidUntil:end,sandboxAccessUntil:end};
 h.w.qa.refresh();
 await h.waitFor(()=>h.dashboard()?.dataset.tab==='reservations','signed active owner opens full app');
 assert.equal(h.dashboard().dataset.readonly,'false');assert.equal(h.dashboard().dataset.plan,'intermediate');
 h.w.qa.connection(false);await h.waitFor(()=>!h.dashboard(),'sandbox data hidden on disconnect');
 h.w.qa.connection(true);await h.waitFor(()=>h.dashboard(),'revalidated on reconnect');
 h.state.storeError={code:'STORE_UNAVAILABLE'};
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-state-changed'));
 await h.waitFor(()=>!h.dashboard(),'unreachable provider blocks access even if the browser reports online');
 h.state.storeError=null;h.w.dispatchEvent(new h.w.Event('unomesa:apple-verification-retry'));
 await h.waitFor(()=>h.dashboard(),'fresh online verification resumes the current tenant');
 h.state.sandbox=null;
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-state-changed'));
 await h.waitFor(()=>!h.dashboard(),'a withdrawn device entitlement closes access before next DB lease check');
});

test('an existing sandbox lease restores after relaunch, respects signed expiration and current ownership',async t=>{
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':{canWrite:false,isOwner:true,trialExempt:false,accessStatus:'expired',paidUntil:'2000-01-01'}}});if(!h)return;
 await h.waitFor(()=>h.w.document.querySelector('.restrictedAccount'),'initial restricted owner');
 let now=Date.now();h.w.Date.now=()=>now;
 const end=new Date(now+60000).toISOString();
 const accepted={canWrite:true,isOwner:true,trialExempt:false,accessStatus:'active',subscriptionStatus:'active',planCode:'basic',paidUntil:end,sandboxAccessUntil:end};
 h.state.accounts['fixture-user']=accepted;
 h.state.sandbox={verified:true,provider:'apple',mode:'test',status:'active',plan:'basic',ends_at:end,sandboxAccessUntil:end,cancel_at_period_end:true};
 h.w.qa.refresh();await h.waitFor(()=>h.dashboard()&&h.delays().includes(60001),'active cancellation stays until paid cutoff');
 now+=60001;h.fire(60001);
 await h.waitFor(()=>!h.dashboard(),'signed period closed even with stale DB payload');
 h.state.accounts['other']={...accepted,isOwner:false};
 h.w.qa.user('other');await h.waitFor(()=>h.w.document.querySelector('.restrictedAccount'),'other login cannot adopt receipt');assert.equal(h.dashboard(),null);
});

test('a browser, a different owner, an exempt account or a suspended business do not request an Apple sandbox grant',async t=>{
 const end=new Date(Date.now()+125000).toISOString();
 const h=await setup(t,{nativeApple:false,sandbox:{verified:true,provider:'apple',mode:'test',status:'active',plan:'advanced',ends_at:end,sandboxAccessUntil:end},
   accounts:{'fixture-user':{canWrite:true,isOwner:true,trialExempt:false,accessStatus:'active',subscriptionStatus:'active',planCode:'advanced',paidUntil:end,sandboxAccessUntil:end}}});
 if(!h)return;await h.waitFor(()=>h.w.document.querySelector('.restrictedAccount'),'browser cannot use a device grant');await h.settle();
 assert.equal(h.state.deviceReads||0,0);
 h.state.nativeApple=true;
 for(const next of [{isOwner:false},{trialExempt:true},{accessStatus:'suspended'}]){
   h.state.accounts['fixture-user']={...h.state.accounts['fixture-user'],isOwner:true,trialExempt:false,accessStatus:'active',...next};
   h.w.qa.refresh();await h.settle();assert.equal(h.state.deviceReads||0,0);assert.equal(h.dashboard(),null);
 }
});

test('TestFlight renews the database-backed session ahead of its lease, and an older server plan never overrides a signed downgrade',async t=>{
 const base={canWrite:false,isOwner:true,trialExempt:false,accessStatus:'expired',paidUntil:'2000-01-01'};
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':base}});if(!h)return;
 await h.waitFor(()=>h.state.deviceReads===1,'native verifier mounted');
 let now=Date.now();h.w.Date.now=()=>now;
 const end=new Date(now+600000).toISOString(), initial=new Date(now+180000).toISOString();
 const applied={...base,canWrite:true,accessStatus:'active',subscriptionStatus:'active',planCode:'advanced',paidUntil:end,sandboxAccessUntil:initial};
 h.state.accounts['fixture-user']=applied;
 const proof={verified:true,provider:'apple',mode:'test',status:'active',plan:'advanced',ends_at:end,sandboxAccessUntil:initial};
 h.state.sandbox=proof;h.w.qa.refresh();
 await h.waitFor(()=>h.dashboard()&&h.delays().includes(135000),'3-minute lease scheduled before expiry');
 const reads=h.state.deviceReads;now+=135000;
 const renewed=new Date(now+180000).toISOString();
 h.state.sandbox={...proof,sandboxAccessUntil:renewed};
 h.state.accounts['fixture-user']={...applied,sandboxAccessUntil:renewed};
 h.fire(135000);await h.waitFor(()=>h.state.deviceReads>reads&&h.delays().includes(180001),'renewed without interacting');
 assert.equal(h.dashboard().dataset.plan,'advanced');
 h.state.sandbox={...proof,plan:'basic',sandboxAccessUntil:renewed};
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-state-changed'));
 await h.waitFor(()=>!h.dashboard(),'new plan waits for matching server permission');
 h.state.accounts['fixture-user']={...applied,sandboxAccessUntil:renewed,planCode:'basic'};h.w.qa.refresh();
 await h.waitFor(()=>h.dashboard()?.dataset.plan==='basic','downgraded plan applied');
});

test('a signed plan change opens when the database catches up, even after the first read still returned the old plan',async t=>{
 const end=new Date(Date.now()+180000).toISOString();
 const previous={isOwner:true,trialExempt:false,canWrite:true,subscriptionStatus:'active',accessStatus:'active',planCode:'basic',paidUntil:end,sandboxAccessUntil:end};
 const original={verified:true,provider:'apple',mode:'test',status:'active',plan:'basic',ends_at:end,sandboxAccessUntil:end};
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':previous},sandbox:original});if(!h)return;
 await h.waitFor(()=>h.dashboard()?.dataset.plan==='basic','currently authorized plan open');
 const reads=h.state.accountCalls;
 h.state.sandbox={...original,plan:'advanced'};
 h.w.dispatchEvent(new h.w.CustomEvent('unomesa:subscription-purchased',{detail:{ownerId:'fixture-user',restaurantId:'fixture-restaurant',provider:'apple',mode:'test'}}));
 await h.waitFor(()=>h.state.accountCalls>reads&&!h.dashboard(),'earlier database plan cannot reopen the old modules');
 assert.equal(h.state.billingMounts,0);
 // The store sheet is already closed. No second tap, focus, or new store receipt.
 h.state.accounts['fixture-user']={...previous,planCode:'advanced'};
 await h.waitFor(()=>h.delays().includes(1500),'a verified change retries a delayed database grant');
 h.fire(1500);
 await h.waitFor(()=>h.dashboard()?.dataset.plan==='advanced'&&h.dashboard()?.dataset.tab==='reservations','matching permission opens the selected plan');
 assert.ok(!h.delays().includes(4000),'reconciliation stops once permissions match');
 assert.equal(h.state.billingMounts,0);
});

test('a confirmed changed plan in TestFlight retries the missing device proof without asking the owner to pay again',async t=>{
 const end=new Date(Date.now()+120000).toISOString();
 const expired={canWrite:false,isOwner:true,trialExempt:false,accessStatus:'expired',paidUntil:'2000-01-01'};
 const pending={verified:true,provider:'apple',mode:'test',status:'active',plan:'intermediate',ends_at:end,sandboxAccessPending:true};
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':expired},sandbox:pending});if(!h)return;
 await h.waitFor(()=>h.delays().includes(1500) && h.loading(),'known paid change remains behind the opening screen');
 h.fire(8000);
 await h.waitFor(()=>h.w.document.body.textContent.includes('Confirming access to your plan'),'a slow verification offers a retry');
 assert.equal(h.state.billingMounts,0);
 assert.equal(h.dashboard(),null);assert.doesNotMatch(h.w.document.body.textContent,/account is restricted|Activate a plan/);
 for(const delay of [1500,4000]){h.fire(delay);await h.settle();assert.equal(h.dashboard(),null);}
 h.state.sandbox={...pending,sandboxAccessPending:false,sandboxAccessUntil:end};
 h.state.accounts['fixture-user']={...expired,canWrite:true,accessStatus:'active',planCode:'intermediate',paidUntil:end,sandboxAccessUntil:end};
 h.fire(10000);
 await h.waitFor(()=>h.dashboard()?.dataset.plan==='intermediate','current signed proof and SQL lease recover access without another tap');
 assert.equal(h.dashboard().dataset.readonly,'false');
});

test('Retry explicitly synchronizes a delayed Advanced receipt once and opens the eligible restaurant',async t=>{
 const end=new Date(Date.now()+240000).toISOString();
 const restricted={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2000-01-01'};
 const pending={verified:true,provider:'apple',mode:'test',status:'active',plan:'advanced',ends_at:end,
   sandboxAccessPending:true,sandboxAccessDiagnostic:'UM-AP-SESSION-RECEIPT'};
 const h=await setup(t,{nativeApple:true,sandbox:pending,accounts:{'fixture-user':restricted}});if(!h)return;
 await h.waitFor(()=>h.delays().includes(8000),'checking the upgrade');
 h.fire(8000);
 const retry=()=>[...h.w.document.querySelectorAll('button')].find(b=>b.textContent.includes('Check my subscription'));
 await h.waitFor(()=>retry(),'manual verification available');
 h.w.qa.focus();h.w.dispatchEvent(new h.w.Event('online'));await h.settle();
 assert.equal(h.state.deviceSyncs||0,0,'automatic events do not prompt the Apple account');
 h.state.holdStore=true;
 retry().click();
 await h.waitFor(()=>h.state.heldStore.length===1&&h.state.deviceSyncs===1,'one user-initiated sync');
 assert.ok(h.w.document.querySelector('button[disabled]')?.textContent.includes('Verifying'));
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-verification-retry'));
 h.state.holdStore=false;
 h.state.sandbox={...pending,sandboxAccessPending:false,sandboxAccessUntil:end};
 h.state.accounts['fixture-user']={...restricted,canWrite:true,accessStatus:'active',subscriptionStatus:'active',planCode:'advanced',paidUntil:end,sandboxAccessUntil:end};
 h.state.heldStore.shift()(h.state.sandbox);
 await h.waitFor(()=>h.dashboard()?.dataset.plan==='advanced','matching signed receipt and Advanced access open the restaurant');
 assert.equal(h.state.deviceSyncs,1);assert.equal(h.state.billingMounts,0);assert.equal(h.dashboard().dataset.readonly,'false');
});

test('a rejected database grant retries verification without starting an Apple account sync',async t=>{
 const end=new Date(Date.now()+240000).toISOString();
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':{canWrite:false,isOwner:true,trialExempt:false,accessStatus:'expired',paidUntil:'2000-01-01'}},
   sandbox:{verified:true,provider:'apple',mode:'test',status:'active',plan:'advanced',ends_at:end,
     sandboxAccessPending:true,sandboxAccessDiagnostic:'UM-AP-SESSION-ELIGIBILITY'}});if(!h)return;
 await h.waitFor(()=>h.delays().includes(8000),'checking database grant');
 h.fire(8000);await h.waitFor(()=>h.w.document.body.textContent.includes('Check my subscription'),'manual retry visible');
 const reads=h.state.deviceReads;
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-verification-retry'));
 await h.waitFor(()=>h.state.deviceReads>reads,'database verification retried');
 assert.equal(h.state.deviceSyncs||0,0);assert.equal(h.dashboard(),null);
});

test('a subscriber who opens the dedicated billing screen can return to the app with one tap',async t=>{
 const h=await setup(t);if(!h)return;
 await h.waitFor(()=>h.dashboard(),'signed in restaurant');
 h.w.dispatchEvent(new h.w.Event('unomesa:billing-return',{cancelable:true}));
 await h.waitFor(()=>h.w.document.querySelector('.billingPage button'),'billing screen');
 const back=h.w.document.querySelector('.billingPage button');
 assert.match(back.textContent,/Back to UnoMesa/);back.click();
 await h.waitFor(()=>h.dashboard(),'return to dashboard');
 assert.equal(h.w.document.querySelector('.billingPage'),null);
});

test('an explicit verified purchase exits dedicated billing for the reservations list but ordinary status updates and other owners cannot',async t=>{
 const h=await setup(t,{query:'?billing=1&app=1'});if(!h)return;
 const billing=()=>h.w.document.querySelector('.billingPage');
 const purchased=detail=>h.w.dispatchEvent(new h.w.CustomEvent('unomesa:subscription-purchased',{detail}));
 const own={restaurantId:'fixture-restaurant',ownerId:'fixture-user',provider:'apple',mode:'test'};
 await h.waitFor(()=>billing(),'billing deep link');
 h.w.qa.refresh();
 purchased({...own,ownerId:'someone-else'});purchased({...own,restaurantId:'other-business'});
 await h.settle();assert.ok(billing());assert.equal(h.dashboard(),null);
 purchased(own);
 await h.waitFor(()=>h.dashboard()?.dataset.tab==='reservations'&&h.dashboard().dataset.view==='list','open reservations after explicit purchase');
 assert.equal(billing(),null);
 assert.equal(new URL(h.w.location.href).search,'?app=1');
 h.w.document.querySelector('[data-testid="settings"]').click();
 await h.waitFor(()=>h.dashboard().dataset.tab==='settings','user navigates away');
 h.w.qa.refresh();await h.settle();assert.equal(h.dashboard().dataset.tab,'settings','no redirect on revalidation');
 purchased({...own,provider:'google_play',mode:'live'});
 await h.waitFor(()=>h.dashboard()?.dataset.tab==='reservations','inline settings purchase redirects the mounted dashboard');
});

test('a confirmed live purchase supersedes an earlier status read and redirects only after a real entitlement is granted',async t=>{
 const account={canWrite:false,isOwner:true,accessStatus:'expired',trialExempt:false,paidUntil:'2001-02-03'};
 const h=await setup(t,{accounts:{'fixture-user':account}});if(!h)return;
 await h.waitFor(()=>h.w.document.querySelector('.restrictedAccount h1'),'restricted screen');
 const event=()=>h.w.dispatchEvent(new h.w.CustomEvent('unomesa:subscription-purchased',{detail:{ownerId:'fixture-user',restaurantId:'fixture-restaurant',provider:'apple',mode:'live'}}));
 event();await h.settle();assert.equal(h.dashboard(),null,'purchase signal alone cannot unlock data');
 h.state.accountMode='hold';h.w.qa.refresh();await h.waitFor(()=>h.state.heldAccounts.length===1,'earlier status read is pending');
 h.state.accounts['fixture-user']={...account,canWrite:true,paidUntil:'2099-01-01',subscriptionStatus:'active'};
 h.state.accountMode='ok';event();
 await h.waitFor(()=>h.dashboard()?.dataset.tab==='reservations'&&h.dashboard().dataset.view==='list','fresh commercial decision opens reservations');
 h.w.qa.releaseAccounts('Late pre-purchase response');await h.settle();
 assert.equal(h.dashboard().querySelector('h1').textContent,'Ready restaurant');
});


test('reservation renewal warnings follow the verified TestFlight period independently of the commercial account', async t=>{
 const localEnd=new Date(Date.now()+180000).toISOString();
 const previousEnd=new Date(Date.now()+90000).toISOString();
 const paid={canWrite:true,isOwner:true,trialExempt:false,planCode:'basic',paidUntil:previousEnd,accessStatus:'active',subscriptionStatus:'active',cancelAtPeriodEnd:true,sandboxAccessUntil:previousEnd};
 const apple={verified:true,provider:'apple',mode:'test',status:'active',plan:'basic',ends_at:localEnd,sandboxAccessUntil:previousEnd,cancel_at_period_end:false};
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':paid},sandbox:apple});if(!h)return;
 const warning=()=>h.w.document.querySelector('[data-testid="expiry-banner"]');
 await h.waitFor(()=>h.dashboard(),'checked TestFlight plan');
 assert.equal(warning(),null,'former commercial cancellation does not appear in the active session');
 h.state.accounts['fixture-user']={...paid,cancelAtPeriodEnd:false};
 h.state.sandbox={...apple,cancel_at_period_end:true};
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-state-changed'));
 await h.waitFor(()=>warning(),'the store confirmed that renewal is disabled');
 assert.equal(warning().dataset.end,localEnd,'the warning must show the deadline for that same store verification');
 h.state.sandbox=apple;
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-state-changed'));
 await h.waitFor(()=>!warning(),'reactivating the verified renewal removes the warning');
 assert.ok(h.dashboard());
});

test('opening iOS reconciles an existing active purchase and its database grant before ever showing subscription options',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03',cancelAtPeriodEnd:true};
 for (const mode of ['test','live']) {
  const h=await setup(t,{nativeApple:true,holdStore:true,accounts:{'fixture-user':expired}});if(!h)return;
  const end=new Date(Date.now()+180000).toISOString();
  const active={verified:true,provider:'apple',mode,status:'active',plan:'intermediate',ends_at:end,cancel_at_period_end:false,
   ...(mode==='test'?{sandboxAccessUntil:end}:{})};
  await h.waitFor(()=>h.state.heldStore.length,'device has not yet answered');
  assert.ok(h.loading());assert.equal(h.state.billingMounts,0);assert.equal(h.dashboard(),null);
  h.state.accountMode='hold';h.state.holdStore=false;h.state.sandbox=active;h.state.heldStore.shift()(active);
  await h.waitFor(()=>h.state.heldAccounts.length,'signed result triggered fresh commercial permission read');
  assert.ok(h.loading());assert.equal(h.state.billingMounts,0);assert.equal(h.dashboard(),null);
  assert.doesNotMatch(h.w.document.body.textContent,/restricted|Confirming access|Activate a plan|Lemon Squeezy/);
  const paid={...expired,canWrite:true,accessStatus:'active',subscriptionStatus:'active',planCode:'intermediate',paidUntil:end,
   cancelAtPeriodEnd:false,...(mode==='test'?{sandboxAccessUntil:end}:{})};
  h.state.accounts['fixture-user']=paid;h.state.accountMode='ok';h.state.heldAccounts.shift()({...h.w.qa.account,...paid});
  await h.waitFor(()=>h.dashboard()?.dataset.plan==='intermediate','authorized plan opened');
  assert.equal(h.state.billingMounts,0);
 }
});

test('an iPhone shows a genuine expired membership only after its scoped device check finds no purchase',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03'};
 const h=await setup(t,{nativeApple:true,holdStore:true,accounts:{'fixture-user':expired}});if(!h)return;
 await h.waitFor(()=>h.state.heldStore.length===1,'device check started');
 assert.ok(h.loading());assert.equal(h.state.billingMounts,0);
 h.state.heldStore.shift()(null);
 await h.waitFor(()=>h.state.billingMounts===1,'subscription options for an actually expired owner');
 assert.match(h.w.document.body.textContent,/Your account is restricted/);assert.equal(h.dashboard(),null);
});

test('a StoreKit update during checkout preserves the same restricted purchase screen until permissions are applied',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03'};
 const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':expired}});if(!h)return;
 const panel=()=>h.w.document.querySelector('[data-testid="billing-panel"]');
 await h.waitFor(()=>h.state.billingMounts===1,'expired restaurant can subscribe');
 const original=panel();
 h.w.document.querySelector('[data-testid="open-sheet"]').click();
 const notify=()=>h.w.dispatchEvent(new h.w.Event('unomesa:apple-state-changed'));
 h.state.storeError={code:'STORE_APPLE_SYNC_PENDING'};notify();
 await h.waitFor(()=>panel()?.dataset.entry==='unverified','device status is temporarily unavailable');
 assert.ok(panel()===original,'the native purchase still owns its mounted callback');
 const end=new Date(Date.now()+120000).toISOString();
 const pending={verified:true,provider:'apple',mode:'test',status:'active',plan:'basic',ends_at:end,sandboxAccessPending:true};
 h.state.storeError=null;h.state.sandbox=pending;notify();
 await h.waitFor(()=>h.delays().includes(8000),'device proof now in progress');
 assert.ok(panel()===original,'a verified transaction awaiting authorization cannot interrupt the sheet');
 assert.equal(h.dashboard(),null);
 h.state.returnFromSheet();assert.equal(h.state.processedSheet,true);
 h.state.accounts['fixture-user']={...expired,canWrite:true,subscriptionStatus:'active',accessStatus:'active',planCode:'basic',paidUntil:end,sandboxAccessUntil:end};
 h.state.sandbox={...pending,sandboxAccessPending:false,sandboxAccessUntil:end};
 h.w.dispatchEvent(new h.w.CustomEvent('unomesa:subscription-purchased',{detail:{ownerId:'fixture-user',restaurantId:'fixture-restaurant',provider:'apple',mode:'test'}}));
 await h.waitFor(()=>h.dashboard()?.dataset.tab==='reservations','restaurant opens after this account is authorized');
 assert.equal(h.state.billingMounts,1);
});

test('a stalled Supabase session read in the iOS observer times out, releases the check and ignores its late answer',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03'};
 const h=await setup(t,{nativeApple:true,holdAppleSession:true,accounts:{'fixture-user':expired}});if(!h)return;
 await h.waitFor(()=>h.state.heldSessions.length===1,'Apple observer waiting on the Supabase SDK');
 assert.equal(h.state.deviceReads||0,0);
 assert.ok(h.delays().includes(12000),'only the stalled observer check has a bounded lifetime');
 h.fire(12000);
 await h.waitFor(()=>h.state.billingMounts===1&&h.w.document.querySelector('[data-entry="unverified"]'),'timeout reveals provider-checked picker automatically');
 assert.equal(h.dashboard(),null);assert.equal(h.state.billingMounts,1);
 assert.doesNotMatch(h.w.document.body.textContent,/Check your connection|Open subscription options/);
 h.state.holdAppleSession=false;
 h.w.dispatchEvent(new h.w.Event('unomesa:apple-verification-retry'));
 await h.waitFor(()=>h.state.billingMounts===1&&h.state.deviceReads===1,'a retry can run without an old SDK result');
 h.state.heldSessions.shift()({data:{session:null},error:null});await h.settle();
 assert.equal(h.state.billingMounts,1);assert.equal(h.state.deviceReads,1);assert.equal(h.state.logouts,0);
 assert.equal(h.w.document.querySelector('[data-testid="billing-panel"]').dataset.entry,'plans');
});

test('a Supabase response from a previous iOS login cannot read StoreKit for that restaurant after switching owners',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03'};
 const h=await setup(t,{nativeApple:true,holdAppleSession:true,accounts:{'fixture-user':expired,'second':{...expired,restaurantId:'second-restaurant'}}});if(!h)return;
 await h.waitFor(()=>h.state.heldSessions.length===1,'old observer is awaiting the SDK');
 h.state.holdAppleSession=false;h.w.qa.user('second');
 await h.waitFor(()=>h.state.proofRoot==='second-restaurant'&&h.state.billingMounts===1,'new login checks its own restaurant');
 const old={user:{id:'fixture-user'},access_token:'e.'+h.w.btoa(JSON.stringify({session_id:'login-fixture-user'}))+'.signed'};
 h.state.heldSessions.shift()({data:{session:old},error:null});await h.settle();
 assert.equal(h.state.deviceReads,1);assert.equal(h.state.proofRoot,'second-restaurant');
 assert.equal(h.state.billingMounts,1);assert.equal(h.dashboard(),null);assert.equal(h.state.logouts,0);
});

test('118 • a slow read lists the plans without a purchase, and the usual store panel opens automatically on a failed read',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03',deletionScheduledAt:'2026-01-01'};
 const h=await setup(t,{nativeApple:true,holdStore:true,accounts:{'fixture-user':expired}});if(!h)return;
 await h.waitFor(()=>h.state.heldStore.length && h.delays().includes(8000),'waiting for device');
 h.fire(8000);
 await h.waitFor(()=>h.w.document.body.textContent.includes('Check my subscription'),'timeout offers retry');
 assert.deepEqual(Array.from(h.w.document.querySelectorAll('.applePlanPreview h3'),e=>e.textContent),['Basic','Intermediate','Advanced']);
 assert.doesNotMatch(h.w.document.body.textContent,/Check your connection|Open subscription options|Subscribe/);
 assert.doesNotMatch(h.w.document.body.textContent,/data will be deleted|Your account is restricted|Activate a plan/);
 assert.equal(h.state.billingMounts,0);assert.equal(h.dashboard(),null);
 h.w.qa.connection(false);h.state.holdStore=false;h.state.storeError={code:'STORE_UNAVAILABLE'};
 h.w.qa.connection(true);h.state.heldStore.shift()(null);
 await h.waitFor(()=>h.state.deviceReads>=2,'rechecked after reconnect');
 await h.waitFor(()=>h.state.billingMounts===1&&h.w.document.querySelector('[data-entry="unverified"]'),'persistent failure displays the real catalog');
 assert.doesNotMatch(h.w.document.body.textContent,/Check your connection|Open subscription options/);
 assert.equal(h.state.billingMounts,1);
 h.state.storeError=null;h.w.dispatchEvent(new h.w.Event('unomesa:apple-verification-retry'));
 await h.waitFor(()=>h.w.document.querySelector('[data-entry="plans"]')&&h.state.billingMounts===1,'verified no purchase on retry');assert.equal(h.dashboard(),null);
});

test('switching owners while the initial Apple check is pending cannot show the first owner’s subscription',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'expired',paidUntil:'2001-02-03'};
 const h=await setup(t,{nativeApple:true,holdStore:true,accounts:{'fixture-user':expired,'second-user':{...expired,restaurantId:'another'}}});if(!h)return;
 await h.waitFor(()=>h.state.heldStore.length===1,'first check');
 h.w.qa.user('second-user');await h.waitFor(()=>h.state.heldStore.length===2,'second check');
 const end=new Date(Date.now()+120000).toISOString();
 h.state.heldStore.shift()({verified:true,provider:'apple',mode:'test',status:'active',plan:'advanced',ends_at:end,sandboxAccessUntil:end});
 await h.settle();assert.ok(h.loading());assert.equal(h.dashboard(),null);assert.equal(h.state.billingMounts,0);
 h.state.heldStore.shift()(null);await h.waitFor(()=>h.state.billingMounts===1,'only the second decision is displayed');
});

test('a store ownership conflict reaches billing for recovery without accepting a different restaurant’s device entitlement',async t=>{
 const end=new Date(Date.now()+120000).toISOString();
 for(const databaseLease of [false,true]){
  const account={isOwner:true,trialExempt:false,canWrite:databaseLease,accessStatus:databaseLease?'active':'expired',
    paidUntil:databaseLease?end:'2001-02-03',sandboxAccessUntil:databaseLease?end:null};
  const h=await setup(t,{nativeApple:true,accounts:{'fixture-user':account},storeError:{code:'STORE_ACCOUNT_MISMATCH'}});if(!h)return;
  await h.waitFor(()=>h.state.billingMounts===1,'original provider and recovery controls appear immediately');
  assert.equal(h.dashboard(),null);
  assert.equal(h.state.returnFromSheet,undefined);
  assert.doesNotMatch(h.w.document.body.textContent,/Confirming access|Check my subscription/);
 }
});

test('a valid commercial trial opens immediately during the iOS read, then shows its reminder once the store reports no purchase',async t=>{
 const trial={isOwner:true,canWrite:true,trialExempt:false,accessStatus:'active',subscriptionStatus:'trialing',paidUntil:null};
 const h=await setup(t,{nativeApple:true,holdStore:true,accounts:{'fixture-user':trial}});if(!h)return;
 const notice=()=>h.w.document.querySelector('[data-testid="trial-notice"]');
 await h.waitFor(()=>h.dashboard() && h.state.heldStore.length===1,'trial restaurant is open while StoreKit is checking');
 assert.equal(h.state.billingMounts,0);assert.equal(notice(),null);
 h.state.heldStore.shift()(null);
 await h.waitFor(()=>notice(),'current trial reminder appears when no purchase was found');
 assert.ok(h.dashboard());assert.equal(h.state.unmounts,0);
});

test('a paid period ending before an old trial date is rechecked while Home remains open', async t => {
 const h = await setup(t);
 if (!h) return;
 await h.waitFor(() => h.dashboard(), 'opened restaurant');
 await h.settle();
 let now = Date.now();
 h.w.Date.now = () => now;
 const accounts = {'fixture-user': {
   canWrite: true, isOwner: true, trialExempt: false, billingEnforcementEnabled: true,
   subscriptionStatus: 'active', accessStatus: 'active', cancelAtPeriodEnd: true,
   paidUntil: new Date(now + 60000).toISOString(), trialEndsAt: new Date(now + 86400000).toISOString(),
 }};
 h.state.accounts = accounts;
 h.w.qa.refresh();
 await h.waitFor(() => h.delays().includes(61000), 'recheck at the end of the paid period');
 assert.ok(h.dashboard(), 'access continues for the whole paid period');
 Object.assign(accounts['fixture-user'], {canWrite: false, subscriptionStatus: 'cancelled', accessStatus: 'expired'});
 now += 61000;
 h.fire(61000);
 await h.waitFor(() => h.w.document.querySelector('.restrictedAccount'), 'verified end takes effect without a focus or sign-in');
 assert.equal(h.dashboard(), null);
});

test('117 • expired trial owner can reach Apple plans and personal deletion without a paid period',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'trialing',paidUntil:null,trialEndsAt:'2001-02-03',billingProvider:null};
 const h=await setup(t,{nativeApple:true,holdStore:true,accounts:{'fixture-user':expired}});if(!h)return;
 await h.waitFor(()=>h.state.heldStore.length===1,'check existing Apple entitlements');
 assert.equal(h.state.billingMounts,0);
 h.state.heldStore.shift()(null);
 await h.waitFor(()=>h.state.billingMounts===1,'show the plan picker once verification finishes');
 const d=h.w.document;
 assert.equal(h.dashboard(),null);
 assert.match(d.body.textContent,/Your free trial has ended/);
 assert.ok(d.querySelector('[data-testid="access-guide"]'));
 assert.ok(d.querySelector('details [data-testid="request-deletion"]'));
 assert.ok(d.querySelector('[data-testid="open-sheet"]'));
});

for(const language of ['es','en'])test('118 • '+language+' iOS owner sees plans on a passive error without a disclosure, sync prompt, or access change',async t=>{
 const expired={isOwner:true,trialExempt:false,canWrite:false,accessStatus:'trialing',paidUntil:null,trialEndsAt:'2001-02-03'};
 const h=await setup(t,{nativeApple:true,language,storeError:{code:'STORE_APPLE_LOOKUP'},accounts:{'fixture-user':expired}});if(!h)return;
 const d=h.w.document;
 await h.waitFor(()=>h.state.billingMounts===1&&d.querySelector('[data-entry="unverified"]'),'automatic product picker');
 assert.equal(h.dashboard(),null);
 assert.ok(d.querySelector('[data-testid="access-guide"]'));
 assert.ok(d.querySelector('details [data-testid="request-deletion"]'));
 assert.doesNotMatch(d.body.textContent,/Check your connection|Revisa tu conexión|Open subscription options|Ver opciones de suscripción|Retry verification|Reintentar verificación/);
 assert.equal(h.state.deviceSyncs||0,0);
 assert.equal(h.state.billingMounts,1);
 const before=d.querySelector('[data-entry]');
 h.state.storeError=null;h.w.qa.focus();
 await h.waitFor(()=>before.dataset.entry==='plans','automatic retry resolves without a replacement screen');
 assert.equal(d.querySelector('[data-entry]'),before);
 assert.equal(h.dashboard(),null);
});
test('118 • a known paid plan with pending permissions lists plan information and protects the existing purchase',async t=>{
 const end=new Date(Date.now()+120000).toISOString();
 const h=await setup(t,{language:'es',nativeApple:true,sandbox:{verified:true,provider:'apple',mode:'test',status:'active',plan:'intermediate',ends_at:end,sandboxAccessPending:true},accounts:{'fixture-user':{canWrite:false,isOwner:true,trialExempt:false,accessStatus:'expired'}}});if(!h)return;
 await h.waitFor(()=>h.delays().includes(8000),'delayed authorization');h.fire(8000);
 await h.waitFor(()=>h.w.document.querySelector('.applePlanPreview'),'read-only plan information');
 assert.equal(h.state.billingMounts,0);
 assert.equal(h.state.deviceSyncs||0,0);
 assert.equal(h.dashboard(),null);
 assert.match(h.w.document.body.textContent,/No necesitas volver a pagar/);
 assert.doesNotMatch(h.w.document.body.textContent,/Revisa tu conexión|Ver opciones de suscripción|Suscribirse|Subscribe/);
});
