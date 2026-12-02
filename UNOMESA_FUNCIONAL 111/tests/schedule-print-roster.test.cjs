require('tsx/cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { readScheduleReferences } = require('../lib/schedule-range.ts');

test('every roster batch for the PDF reads current active employees in the restaurant; historical reads keep inactive employees', async () => {
  const ids = Array.from({ length: 201 }, (_, i) => 'employee-' + i);
  const requests = [];
  const client = createClient('https://fixture.invalid', 'fixture-key', {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const url = new URL(input);
      requests.push(url);
      assert.equal(url.pathname, '/rest/v1/v2_employees');
      assert.equal(url.searchParams.get('restaurant_id'), 'eq.dish-test');
      return Response.json([]);
    } },
  });
  const args = [client, 'dish-test', 'v2_employees', 'id,name,active', ids];
  await readScheduleReferences(...args, true);
  await readScheduleReferences(...args);
  assert.deepEqual(requests.map(r => r.searchParams.get('active')), ['eq.true', 'eq.true', null, null]);
  assert.deepEqual(requests.map(r => r.searchParams.get('id')), [
    'in.(' + ids.slice(0, 200).join(',') + ')', 'in.(employee-200)',
    'in.(' + ids.slice(0, 200).join(',') + ')', 'in.(employee-200)',
  ]);
});
