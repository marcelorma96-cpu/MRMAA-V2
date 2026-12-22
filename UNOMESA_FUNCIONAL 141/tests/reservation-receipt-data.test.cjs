require('tsx/cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { prepareReservationReceipt } = require('../lib/reservation-receipt-data.ts');
const { reservationReceiptTheme } = require('../lib/reservation-receipt-theme.ts');

const tenant = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const bookingId = '33333333-3333-4333-8333-a123b456c789';
const area1 = '44444444-4444-4444-8444-444444444444';
const area2 = '55555555-5555-4555-8555-555555555555';
const origin = 'https://fixture.supabase.co';

function scenario(options = {}) {
  const restaurantId = options.tenant ?? tenant;
  const row = { id: bookingId, restaurant_id: restaurantId, client_name: 'Alba López', guests: 8, status: 'pendiente',
    area: 'Salón', area_id: area1, area_ids: [area1, area2], event_date: '2026-12-05', event_time: '19:03:00', ...options.row };
  const brand = { id: restaurantId, name: 'Restaurante QA', logo: '', address: 'Calle 1', time_format: '12h', currency: 'GTQ', ...options.brand };
  const calls = [];
  const client = createClient(origin, 'fixture-key', {auth:{persistSession:false}, global:{fetch:async (input, init) => {
    const url = new URL(input), table = url.pathname.split('/').pop(), q = url.searchParams;
    calls.push({table,q});
    assert.equal(init.method, 'GET');
    if (table === 'v2_reservations') {
      assert.equal(q.get('restaurant_id'), 'eq.' + restaurantId);
      assert.equal(q.get('id'), 'eq.' + bookingId);
      assert.equal(q.get('deleted_at'), 'is.null');
      assert(q.get('select').split(',').includes('deposit'));
      assert.doesNotMatch(q.get('select'), /\*|phone|notes|payment_method|email|balance|menu|quote/);
      if (options.legacy && q.get('select').includes('area_ids')) {
        return Response.json({code:'42703',message:'column v2_reservations.area_ids does not exist'}, {status:400});
      }
      return Response.json(options.deleted ? [] : [row]);
    }
    if (table === 'v2_restaurants') {
      assert.equal(q.get('id'), 'eq.' + restaurantId);
      assert.deepEqual(q.get('select').split(','), [
        'id','name','currency','logo:settings->>logo_data_url','address:settings->>business_address','time_format:settings->>time_format',
        'quote_font:settings->>quote_font','quote_style:settings->>quote_style','quote_color:settings->>quote_color',
        'quote_text_color:settings->>quote_text_color','quote_header_color:settings->>quote_header_color',
        'quote_middle_color:settings->>quote_middle_color','quote_accent:settings->>quote_accent',
      ]);
      return Response.json([brand]);
    }
    assert.equal(table, 'v2_reservation_areas');
    assert.equal(q.get('restaurant_id'), 'eq.' + restaurantId);
    assert.equal(q.get('select'), 'id,name');
    assert.equal(q.get('id'), 'in.(' + [area1,area2].join(',') + ')');
    return Response.json([{id:area2,name:'Jardín'}, {id:area1,name:'Salón'}]);
  }}});
  return { calls, row, brand, read:(language='es') => prepareReservationReceipt(client, restaurantId, bookingId, language, new AbortController().signal) };
}

test('receipt reads only client-visible fields from the selected booking and venue; every new generation uses the saved status',async () => {
  const f = scenario();
  assert.deepEqual(await f.read(), {
    language:'es', restaurantName:'Restaurante QA', reference:'A123-B456-C789', guestName:'Alba López',
    dateLabel:'Sábado 5 de diciembre de 2026',timeLabel:'7:03 p. m.',guests:8,status:'pendiente',
    depositLabel:null,areaLabel:'Salón + Jardín',address:'Calle 1',logo:null,theme:reservationReceiptTheme(),
  });
  f.row.status = 'cancelada';
  const cancelled = await f.read('en');
  assert.equal(cancelled.status,'cancelada');
  assert.equal(cancelled.dateLabel,'Saturday, December 5, 2026');
  assert.equal(cancelled.timeLabel,'7:03 PM');
});

test('only the booking’s current, positive registered deposit is offered, in the currency of its own restaurant', async () => {
  const first = scenario({row:{deposit:'1270.50'},brand:{currency:'GTQ'}});
  const second = scenario({tenant:other,row:{deposit:15.8},brand:{currency:'USD'}});
  const pesos = scenario({row:{deposit:35.25},brand:{currency:'MXN'}});
  const clean = label => label.replace(/[\s\u00a0]+/g, '');
  assert.equal(clean((await first.read()).depositLabel), 'Q1,270.50');
  assert.equal(clean((await second.read('en')).depositLabel), '$15.80');
  assert.equal(clean((await pesos.read('es')).depositLabel), '$35.25');
  first.row.deposit = 50;
  assert.equal(clean((await first.read()).depositLabel), 'Q50.00');
  for (const deposit of [null, 0, '0.00', -1, '', 'NaN', 'texto', '0x10', 0.001]) {
    first.row.deposit = deposit;
    assert.equal((await first.read()).depositLabel, null);
  }
  assert.equal(clean((await second.read('en')).depositLabel), '$15.80');
});

test('each new receipt reads the selected restaurant’s current design', async () => {
  const first = scenario({brand:{quote_style:'clasica',quote_header_color:'#263146',quote_accent:'#ad5123'}});
  const second = scenario({tenant:other,brand:{quote_style:'moderna',quote_header_color:'#314c36',quote_accent:'#324f36'}});
  const firstIssue = await first.read();
  const secondIssue = await second.read();
  assert.deepEqual(firstIssue.theme, reservationReceiptTheme(first.brand));
  assert.deepEqual(secondIssue.theme, reservationReceiptTheme(second.brand));
  assert.notDeepEqual(secondIssue.theme, firstIssue.theme);

  first.brand.quote_header_color = '#401433';
  const revised = await first.read();
  assert.deepEqual(revised.theme, reservationReceiptTheme(first.brand));
  assert.notDeepEqual(revised.theme, firstIssue.theme);
  assert.deepEqual((await second.read()).theme, secondIssue.theme);
});

test('missing older area_ids and blank optional fields preserve the original record without inventing times or quantities',async () => {
  const f = scenario({legacy:true, row:{area_ids:null, guests:0, status:null, event_time:null}});
  const value = await f.read();
  assert.equal(value.areaLabel,'Salón');
  assert.equal(value.timeLabel,'');
  assert.equal(value.guests,0);
  assert.equal(value.status,null);
  assert.equal(f.calls.filter(c => c.table === 'v2_reservations').length,2);
  assert.equal(f.calls.some(c => c.table === 'v2_reservation_areas'),false);
});

test('trash or mismatched booking/venue identity stops before exporting; a missing or foreign venue logo falls back to text',async () => {
  for (const options of [{deleted:true}, {row:{restaurant_id:other}}, {row:{id:other}}, {brand:{id:other}}]) {
    await assert.rejects(scenario(options).read(), /ya no está disponible/);
  }
  const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = origin;
    const value = await scenario({brand:{time_format:'24h',logo:origin+'/storage/v1/object/public/mrmaa-branding/'+other+'/logo.png'}}).read();
    assert.equal(value.timeLabel,'19:03');
    assert.equal(value.logo,null); // No Image constructor or network is used for a foreign source.
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
  }
});
