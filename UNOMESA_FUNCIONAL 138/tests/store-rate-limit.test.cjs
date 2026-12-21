const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = ts.transpileModule(fs.readFileSync('lib/billing-server.ts', 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;

function fixture() {
  const counts = new Map();
  const client = {rpc: async (name, {p_bucket, p_subject_hash, p_limit, p_window_seconds}) => {
    assert.equal(name, 'v2_take_rate_limit');
    assert.match(p_subject_hash, /^[a-f0-9]{64}$/);
    assert.equal(p_window_seconds, 60);
    const key = p_bucket + ':' + p_subject_hash;
    const count = (counts.get(key) || 0) + 1;
    counts.set(key, count);
    return {data: count <= p_limit};
  }};
  const env = {NEXT_PUBLIC_SUPABASE_URL:'fixture', NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture', SUPABASE_SECRET_KEY:'fixture'};
  const mocks = {'./site-origin':{}, './server-scale':{}, '@/lib/mfa':{}, '@supabase/supabase-js':{createClient:()=>client}};
  const out = {};
  vm.runInNewContext(source, {exports:out, process:{env}, require:name=>mocks[name] || require(name)});
  return (ip, bucket, owner) => out.strictRateLimit({headers: new Headers({'x-forwarded-for':ip})}, bucket, 2, owner);
}

test('owner checkout budgets are separate across shared Wi-Fi, across read traffic, and stable across devices', async () => {
  const take = fixture();
  for (let i=0;i<2;i++) await take('network-A','billing:store-read','owner-a');
  await assert.rejects(take('network-A','billing:store-read','owner-a'), {status:429,code:'STORE_RATE_LIMIT'});
  for (let i=0;i<2;i++) await take('network-A','billing:store-write','owner-a');
  await assert.rejects(take('network-B','billing:store-write','owner-a'), {status:429});
  await take('network-A','billing:store-write','owner-b');
});

test('many owners on one network remain bounded, and unscoped endpoints retain their old per-network budget', async () => {
  const take = fixture();
  for (let i=0;i<20;i++) await take('network-A','billing:store-write','owner-'+i);
  await assert.rejects(take('network-A','billing:store-write','owner-20'), {status:429});
  await take('network-B','billing:store-write','another-owner');
  await take('network-A','register');
  await take('network-A','register');
  await assert.rejects(take('network-A','register'), {status:429,code:'BILLING_ERROR'});
  await take('network-B','register');
});
