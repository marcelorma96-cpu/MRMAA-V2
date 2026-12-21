require('tsx/cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { reservationReceiptTheme } = require('../lib/reservation-receipt-theme.ts');

test('legacy ink supplies missing fields; invalid colors and unsupported typefaces use document defaults', () => {
  const defaults = reservationReceiptTheme();
  assert.equal(defaults.style, 'moderna');
  const legacy = reservationReceiptTheme({ quote_color: '#234', quote_style: 'clasica', quote_font: 'Times New Roman' });
  assert.equal(legacy.text, '#223344');
  assert.equal(legacy.header, '#223344');
  assert.equal(legacy.middle, '#223344');
  assert.match(legacy.fontFamily, /^"Times New Roman"/);
  const unrecognized = reservationReceiptTheme({
    quote_color: 'none', quote_text_color: 'rgba(255,255,255,0)', quote_font: 'unknown family',
    quote_header_color: '#xx22cc', quote_style: 'unknown', quote_accent: '',
  });
  assert.deepEqual(unrecognized, defaults);
});

test('light lettering and accents stay distinguishable even when the restaurant chooses matching colors', () => {
  const theme = reservationReceiptTheme({
    quote_header_color: '#FFF', quote_text_color: '#ffffff', quote_middle_color: '#000', quote_accent: '#000',
  });
  assert.equal(theme.header, '#ffffff');
  assert.equal(theme.headerText, '#000000');
  assert.equal(theme.middleText, '#ffffff');
  assert.equal(theme.decoration, '#ffffff');
  assert.notEqual(theme.text, '#ffffff');
  assert.equal(theme.accent, '#000000');
});
