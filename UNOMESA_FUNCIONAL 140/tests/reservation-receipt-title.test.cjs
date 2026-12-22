require('tsx/cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reservationReceiptTitle } = require('../lib/reservation-receipt-image.ts');

test('a customer receipt uses the saved reservation status, including older localized spellings', () => {
  for (const [status, es, en] of [
    [' CONFIRMADA ', 'Reservación confirmada', 'Reservation confirmed'],
    ['pendiente', 'Reservación pendiente', 'Reservation pending'],
    ['completed', 'Reservación completada', 'Reservation completed'],
    ['canceled', 'Reservación cancelada', 'Reservation cancelled'],
    ['cancelado', 'Reservación cancelada', 'Reservation cancelled'],
    ['otro estado', 'Comprobante de reservación', 'Reservation details'],
    [null, 'Comprobante de reservación', 'Reservation details'],
  ]) {
    assert.equal(reservationReceiptTitle(status, 'es'), es);
    assert.equal(reservationReceiptTitle(status, 'en'), en);
  }
});
