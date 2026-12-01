const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');

const live = 'https://www.unomesa.com';
const sandbox = 'https://sandbox.unomesa.com';
const sandboxRef = 's'.repeat(20), liveRef = 'p'.repeat(20);
const fixtureEnv = {
  APPLE_SANDBOX_DEPLOYMENT: 'true', APPLE_SANDBOX_PROJECT_REF: sandboxRef,
  APPLE_PRODUCTION_PROJECT_REF: liveRef, APPLE_BILLING_MODE: 'test',
  NEXT_PUBLIC_SITE_URL: sandbox, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_example',
  NEXT_PUBLIC_SUPABASE_URL: `https://${sandboxRef}.supabase.co`, SUPABASE_SECRET_KEY: 'sb_secret_example',
};

function fixture({ built = true, environment = {}, marker = true, publicKeyValid = true } = {}) {
  const env = built ? { ...fixtureEnv, ...environment } : { ...environment };
  const calls = [];
  const context = { process: { env }, console, URL, Headers, Response, AbortSignal, Date, Promise,
    fetch: async (url, options) => {
      calls.push('public');
      assert.equal(url.toString(), fixtureEnv.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1/settings');
      assert.equal(options.headers.apikey, fixtureEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY);
      return new Response(null, { status: publicKeyValid ? 200 : 401 });
    } };
  function load(file) {
    const scope = { ...context, exports: {}, require: (name) => {
      if (name === 'next/server') return { NextResponse };
      if (name === '@supabase/supabase-js') return { createClient: (url, secret) => ({
        rpc: async () => { calls.push('marker');
          return { data: marker && { site_origin: sandbox, sandbox_project_ref: sandboxRef, production_project_ref: liveRef } }; }
      }) };
      if (name.endsWith('/apple-request-url')) return load('lib/apple-request-url.ts');
      if (name === './lib/apple-sandbox-deployment') return load(name + '.ts');
      throw Error(name);
    } };
    let source = readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const name of ['NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_URL']) {
      const value = built ? fixtureEnv[name] : undefined;
      source = source.replaceAll('process.env.' + name, JSON.stringify(value) || 'undefined');
    }
    source = source.replaceAll('process.env.UNOMESA_BUILT_FOR_APPLE_SANDBOX', JSON.stringify(String(built)));
    vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), scope);
    return scope.exports;
  }
  const { proxy } = load('proxy.ts');
  const { GET } = load('app/api/billing/apple-environment/route.ts');
  function request(url) { return new NextRequest(url, { headers: { host: new URL(url).host } }); }
  return { calls, discoveryRequest: GET, proxyRequest: proxy, run: (url) => proxy(request(url)), mode: (url) => GET(request(url)), env };
}

test('a normal build serves existing production pages without calls and refuses the isolated domain', async () => {
  const app = fixture({ built: false, environment: { APPLE_BILLING_MODE: 'test' } });
  assert.equal((await app.run(live + '/mobile')).status, 200);
  assert.equal((await app.run(sandbox + '/mobile')).status, 503);
  assert.deepEqual(app.calls, []);
  assert.deepEqual(await app.mode(live + '/api/billing/apple-environment').json(), { mode: 'test' });
  app.env.APPLE_BILLING_MODE = 'live';
  assert.deepEqual(await app.mode(live + '/api/billing/apple-environment').json(), { mode: 'live' });
  assert.equal(app.mode(sandbox + '/api/billing/apple-environment').status, 503);
  app.env.APPLE_BILLING_MODE = 'typo';
  assert.equal(app.mode(live + '/api/billing/apple-environment').status, 503);
  assert.match(app.mode(live + '/api/billing/apple-environment').headers.get('cache-control'), /no-store/);
});

test('fresh sandbox can open all Apple flows only after an isolated DB and public key check', async () => {
  const app = fixture();
  for (const path of ['/mobile', '/auth/google', '/_next/static/client.js', '/api/billing/store', '/api/billing/refresh', '/api/billing/apple', '/api/billing/store-reconcile']) {
    const response = await app.run(sandbox + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
  }
  assert.deepEqual(app.calls, ['marker', 'public']);
  for (const path of ['checkout', 'google-play', 'branches', 'webhook', 'change', 'resume', 'portal']) {
    assert.equal((await app.run(sandbox + '/api/billing/' + path)).status, 404);
  }
  assert.equal((await app.run(live + '/mobile')).status, 503);
  assert.equal((await app.run('https://review.vercel.app/mobile')).status, 503);
});

test('deny mismatched public URL, credentials, deployment, DB marker or project before serving private UI', async () => {
  for (const environment of [{ NEXT_PUBLIC_SITE_URL: live }, { NEXT_PUBLIC_SUPABASE_URL: `https://${liveRef}.supabase.co` },
    { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'unexpected-key' }, { APPLE_PRODUCTION_PROJECT_REF: sandboxRef },
    { APPLE_SANDBOX_DEPLOYMENT: 'false' }, { GOOGLE_PLAY_BILLING_ENABLED: 'true' }, { LEMON_SQUEEZY_API_KEY: 'test' }, { APPLE_BILLING_MODE: 'live' }]) {
    assert.equal((await fixture({ environment }).run(sandbox + '/mobile')).status, 503);
  }
  for (const options of [{ marker: false }, { publicKeyValid: false }]) {
    const app = fixture(options);
    for (const path of ['/api/register', '/_next/static/chunk.js']) {
      assert.equal((await app.run(sandbox + path)).status, 503);
    }
    assert.equal(app.calls.filter(x => x === 'marker').length, 2);
  }
});

test('the fixed TLS reverse proxy preserves the two public origins on Next loopback requests', async () => {
  const liveApp = fixture({ built: false, environment: { APPLE_BILLING_MODE: 'test' } });
  const isolatedApp = fixture();
  function loopback(host, protocol, forwarded = host) {
    return new NextRequest('http://127.0.0.1:3000/mobile', {
      headers: { host, 'x-forwarded-proto': protocol, 'x-forwarded-host': forwarded }
    });
  }
  assert.equal(liveApp.discoveryRequest(loopback('www.unomesa.com','https')).status, 200);
  assert.equal(liveApp.discoveryRequest(loopback('www.unomesa.com','http')).status, 503);
  assert.equal(liveApp.discoveryRequest(loopback('untrusted.example','https','www.unomesa.com')).status, 503);
  assert.equal((await isolatedApp.proxyRequest(loopback('sandbox.unomesa.com','https'))).status, 200);
  assert.equal((await isolatedApp.proxyRequest(loopback('sandbox.unomesa.com','https','www.unomesa.com'))).status, 503);
});

test('only a single explicitly configured prerelease build uses sandbox during live production', async () => {
  const app = fixture({ built: false, environment: { APPLE_BILLING_MODE: 'live', APPLE_REVIEW_BUILD: '34' } });
  const url = live + '/api/billing/apple-environment';
  for (const query of ['', '?build=33', '?build=034', '?build=34&build=34']) {
    assert.equal((await app.mode(url + query).json()).mode, 'live');
  }
  assert.equal((await app.mode(url + '?build=34').json()).mode, 'test');
  app.env.APPLE_REVIEW_BUILD = '*';
  assert.equal((await app.mode(url + '?build=*').json()).mode, 'live');
  delete app.env.APPLE_REVIEW_BUILD;
  assert.equal((await app.mode(url + '?build=34').json()).mode, 'live');
});
