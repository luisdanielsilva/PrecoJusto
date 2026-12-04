const { test } = require('node:test');
const assert = require('node:assert');
const { scoreMatcher } = require('../src/matcher/eval');

const set = { products: [
  { ean: '1', name: 'Leite', quantity: '1 L', expect: { Continente: 'C1', 'Pingo Doce': 'P1' } },
  { ean: '2', name: 'Água', quantity: '1,5 L', expect: { Continente: null, 'Pingo Doce': 'P2' } },
] };

test('right, missed and wrong are counted; a wrong multipack and a wrong Continente match fail the set', () => {
  const r = scoreMatcher(set, {
    1: [{ chain: 'Continente', status: 'matched', pid: 'C1', note: 'EAN match' }, { chain: 'Pingo Doce', status: 'not_found' }],
    2: [{ chain: 'Continente', status: 'matched', pid: 'CX', note: 'EAN match' }, { chain: 'Pingo Doce', status: 'matched', pid: 'PX', size: '6 x 1,5 L', note: 'brand' }],
  });
  assert.deepStrictEqual(r.totals, { right: 1, wrong: 2, missed: 1, multipack_mistakes: 1, continente_wrong: 1, without_reason: 0 });
  assert.strictEqual(r.done, false);
});

test('a clean run is done even with misses (missing is safer than wrong)', () => {
  const r = scoreMatcher(set, {
    1: [{ chain: 'Continente', status: 'matched', pid: 'C1', note: 'EAN match' }, { chain: 'Pingo Doce', status: 'not_found' }],
    2: [{ chain: 'Continente', status: 'not_found' }, { chain: 'Pingo Doce', status: 'matched', pid: 'P2', note: 'same size' }],
  });
  assert.strictEqual(r.totals.wrong, 0);
  assert.strictEqual(r.done, true);
});
