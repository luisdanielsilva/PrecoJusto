const { test } = require('node:test');
const assert = require('node:assert');
const { scoreReceipt } = require('../src/receipt-eval');

test('scoring: right lines, missed, extra, corrections needed, total/date/chain', () => {
  const expected = { chain: 'Continente', date: '2026-12-03', total_cents: 437, lines: [
    { text: 'LEITE MG MIMOSA 1L', price_cents: 178 }, { text: 'PAO FORMA', price_cents: 129 }, { text: 'AZEITE GALLO 75CL', price_cents: 130 }] };
  const got = { chain: 'continente', date: '2026-12-03', total_cents: 437, lines: [
    { text: 'LEITE MG MIMOSA 1 L', price_cents: 178 }, { text: 'PAO FORMA', price_cents: 192 }, { text: 'AZEITE GALLO', price_cents: 130 }] };
  assert.deepStrictEqual(scoreReceipt(expected, got), { lines_expected: 3, right: 2, missed: 1, extra: 1, corrections: 2, total_ok: true, date_ok: true, chain_ok: true });
});
