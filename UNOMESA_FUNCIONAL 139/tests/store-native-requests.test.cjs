const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const load = require('./helpers/load-ts.cjs');

function bridge(provider) {
  const window = new EventTarget();
  const requests = [];
  const timers = new Set();
  window.__unomesaStoreBilling = provider;
  window.webkit = {messageHandlers: {unomesa: {postMessage: (message) => requests.push(message)}}};
  const {storeRequest} = load('lib/store-native.ts', {
    './store-billing-message': load('lib/store-billing-message.ts')
  }, {
    window,
    crypto: webcrypto,
    setTimeout(callback, delay) {
      const timer = {callback, delay};
      timers.add(timer);
      return timer;
    },
    clearTimeout: (timer) => timers.delete(timer)
  });
  function reply(index, values) {
    const event = new Event('unomesa:store-result');
    event.detail = {requestId: requests[index].requestId, ...values};
    window.dispatchEvent(event);
  }
  return {storeRequest, requests, timers, reply};
}

for (const provider of ['apple', 'google_play']) {
  test(provider + ' catalog timeout enables retry, ignores a late reply and never starts a purchase', async () => {
    const {storeRequest, requests, timers, reply} = bridge(provider);
    const first = storeRequest('catalog');
    const [timeout] = timers;
    assert.equal(timeout.delay, 15_000);
    timeout.callback();
    await assert.rejects(first, {code: 'STORE_CATALOG_UNAVAILABLE'});
    assert.equal(timers.size, 0);

    const retry = storeRequest('catalog');
    reply(0, {products: []});
    assert.equal(timers.size, 1);
    const products = [{productId: 'example', price: '$10'}];
    reply(1, {products});
    assert.deepEqual((await retry).products, products);
    assert.deepEqual(requests.map(request => request.action), ['catalog', 'catalog']);
    assert.equal(timers.size, 0);
  });
}

test('confirmation, restore and subscription management retain the interactive deadline', async () => {
  for (const action of ['purchase', 'restore', 'manage']) {
    const {storeRequest, timers, reply} = bridge('apple');
    const result = storeRequest(action);
    assert.equal([...timers][0].delay, 180_000);
    reply(0, {cancelled: true});
    assert.equal((await result).cancelled, true);
  }
});
