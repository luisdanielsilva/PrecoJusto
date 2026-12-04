const { test } = require('node:test');
const assert = require('node:assert');
const { parsePrice } = require('../src/money');

test('accepted forms', () => {
  const cases = { '1,05': 105, '1.05': 105, '1,05 €': 105, '€1,05': 105, '€ 1,05': 105, '1': 100, '0,5': 50, '0,05': 5,
    '12,9': 1290, '500': 50000, '1,10': 110, ' 2,49 ': 249, '3,99 €': 399, '7 EUR': 700 };
  for (const [text, cents] of Object.entries(cases)) assert.deepStrictEqual(parsePrice(text), { ok: true, cents }, text);
});

test('no floating-point surprises', () => {
  for (let c = 1; c <= 50000; c += 7) {
    const text = `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;
    assert.strictEqual(parsePrice(text).cents, c, text);
  }
  assert.strictEqual(parsePrice('0,1').cents + parsePrice('0,2').cents, 30);
  assert.strictEqual(parsePrice('1,10').cents, 110);
  assert.strictEqual(parsePrice('4,35').cents, 435);
});

test('rejected forms with a pt-PT message', () => {
  for (const text of ['', '  ', null, '-1', '-0,50', '1,055', '0', '0,00', '500,01', '1000', 'abc', '1,2,3', '1.234,56', ',5']) {
    const r = parsePrice(text);
    assert.strictEqual(r.ok, false, String(text));
    assert.ok(r.message && /[a-zá-ú]/i.test(r.message), String(text));
  }
  assert.match(parsePrice('1,055').message, /2 casas decimais/);
  assert.match(parsePrice('-1').message, /negativo/);
  assert.match(parsePrice('600').message, /500 €/);
});
