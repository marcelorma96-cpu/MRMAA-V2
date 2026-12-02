const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const compile = path => ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;
const plans = {};
vm.runInNewContext(compile('lib/plans.ts'), {exports: plans, process});
const hookCode = compile('components/use-apple-trial-plan.ts') + '\nexports.select = (account,state,now) => currentTrial(account, now) ? verifiedTrialDisplay(account.planCode, account.trialEndsAt, state, now) : null;';
const at = Date.parse('2031-01-10T00:00:00Z');
const date = offset => new Date(at + offset).toISOString();
const owner = {restaurantId:'A', billingRootId:'A', isOwner:true, canWrite:true, trialExempt:false,
  trialEndsAt:date(300_000), subscriptionStatus:'trialing', paidUntil:null, planCode:'advanced'};
const sandbox = {provider:'apple', verified:true, mode:'test', status:'active', plan:'basic', ends_at:date(200_000)};
const session = {access_token:'token-A'};

function runtime(native = true) {
  const reads = [], effects = [], slots = [], timers = new Map();
  let idx = 0, now = at;
  const react = {
    useState(init) {
      const i = idx++;
      if (!(i in slots)) slots[i] = {value:init};
      return [slots[i].value, value => { slots[i].value = value; }];
    },
    useEffect(run, deps) {
      const i = idx++, prior = slots[i];
      if (prior && prior.deps.every((v,j) => Object.is(v, deps[j]))) return;
      prior?.cleanup?.();
      const entry = {deps};
      slots[i] = entry;
      effects.push(() => {entry.cleanup = run();});
    },
  };
  const store = {
    supportsAppleStoreState: () => native,
    readAppleStoreState(args) {
      return new Promise((resolve,reject) => reads.push({...args,resolve,reject}));
    },
  };
  const errors = {}; vm.runInNewContext(compile('lib/store-billing-message.ts'), {exports:errors});
  const modules = {react, '@/lib/store-billing-message':errors, '@/lib/plans':plans, '@/lib/apple-store-session':store};
  const out = {}, document = new EventTarget(), window = new EventTarget();
  vm.runInNewContext(hookCode, {exports:out, require:id=>modules[id], document, window, AbortController,
    Date: class extends Date { static now(){return now;} },
    setTimeout(fn,ms){const id=Symbol();timers.set(id,{fn,ms});return id;}, clearTimeout:id=>timers.delete(id)});
  return {select:out.select, reads, window, timers,
    render(auth=session,account=owner) {
      idx = 0;
      const plan = out.useAppleTrialPlan(auth,account);
      while (effects.length) effects.shift()();
      return plan;
    }, setTime(value){now=value;}, settle:()=>new Promise(resolve=>setImmediate(resolve))};
}

test('a verified Apple test purchase can only narrow the active owner trial until its original cutoff', () => {
  const {select} = runtime();
  for (const [source, purchased, expected] of [
    ['advanced','basic','basic'], ['advanced','intermediate','intermediate'], ['advanced','advanced','advanced'],
    ['basic','advanced','basic'], ['intermediate','advanced','intermediate'],
  ]) {
    const result=select({...owner, planCode:source},{...sandbox,plan:purchased,ends_at:date(500_000)},at);
    assert.equal(result.plan,expected);
    assert.equal(result.until,Date.parse(owner.trialEndsAt));
  }
  for (const change of [{provider:'google_play'},{mode:'live'},{verified:false},{status:'cancelled'},{ends_at:date(0)},{ends_at:'invalid'},{plan:'other'}])
    assert.equal(select(owner,{...sandbox,...change},at),null);
  for (const change of [{trialExempt:true},{isOwner:false},{canWrite:false},{paidUntil:date(200_000)},
    {subscriptionStatus:'active'},{trialEndsAt:date(0)}])
    assert.equal(select({...owner,...change},sandbox,at),null);
});

test('web, nonowners, expired trials and complimentary or paid accounts never query device proofs', () => {
  const web=runtime(false);
  assert.equal(web.render(),null);
  assert.equal(web.reads.length,0);
  const native=runtime();
  for(const change of [{isOwner:false},{trialExempt:true},{canWrite:false},{trialEndsAt:date(-1)},{paidUntil:date(100)}])
    assert.equal(native.render(session,{...owner,...change}),null);
  assert.equal(native.reads.length,0);
});

test('billing updates and a changed restaurant or login never expose a previous test tier',async () => {
  const h=runtime();
  assert.equal(h.render(),null);
  assert.equal(h.reads[0].restaurantId,'A');
  h.reads[0].resolve(sandbox); await h.settle(); assert.equal(h.render(),'basic');
  h.window.dispatchEvent(new Event('mrmaa:billing-updated'));
  const next={...owner,billingRootId:'B',restaurantId:'B'};
  assert.equal(h.render(session,next),null);
  assert.ok(h.reads[1].signal.aborted);
  h.reads[1].resolve(sandbox); await h.settle(); assert.equal(h.render(session,next),null);
  h.reads[2].resolve({...sandbox,plan:'intermediate'}); await h.settle();
  assert.equal(h.render(session,next),'intermediate');
  const otherSession={access_token:'token-B'};
  assert.equal(h.render(otherSession,next),null);
  h.reads[3].resolve({...sandbox,mode:'live'}); await h.settle();
  assert.equal(h.render(otherSession,next),null);
  assert.equal(h.render(null,null),null);
});

test('a new canonical restriction wins immediately while StoreKit is still loading',async () => {
  const h=runtime();
  h.render(); h.reads[0].resolve({...sandbox,plan:'advanced'}); await h.settle();
  assert.equal(h.render(),'advanced');
  assert.equal(h.render(session,{...owner,planCode:'basic'}),'basic');
  assert.equal(h.render(session,{...owner,canWrite:false}),null);
});

test('a network failure cannot extend a test preview past verification or the free trial',async()=>{
  const h=runtime();
  h.render();
  h.reads[0].resolve({...sandbox,ends_at:date(100)});await h.settle();assert.equal(h.render(),'basic');
  h.window.dispatchEvent(new Event('mrmaa:billing-updated'));
  h.reads[1].reject(new Error('offline'));await h.settle();assert.equal(h.render(),'basic');
  h.setTime(at+101);
  for(const {fn} of [...h.timers.values()])fn();
  assert.equal(h.render(),null);
  h.reads[2].resolve(null);await h.settle();assert.equal(h.render(),null);
});

test('a definitive StoreKit ownership mismatch restores the original dashboard trial without extending it', async()=>{
 const h=runtime();
 h.render(); h.reads[0].resolve(sandbox); await h.settle(); assert.equal(h.render(),'basic');
 h.window.dispatchEvent(new Event('mrmaa:billing-updated'));
 h.reads[1].reject(Object.assign(new Error('UM-AP-CHAIN'),{code:'STORE_ACCOUNT_MISMATCH'}));
 await h.settle(); assert.equal(h.render(),null); assert.equal(h.timers.size,0);
 assert.equal(owner.trialEndsAt,date(300_000));
});
