const { test } = require('node:test');
const assert = require('node:assert');
const { parseSize, sameSize, isMultipack } = require('../src/size');

test('parses the usual Portuguese pack sizes', () => {
  const cases = {
    '330 ml': [1, 330, 'ml'], '0,33 L': [1, 330, 'ml'], '33 cl': [1, 330, 'ml'], '1,5L': [1, 1500, 'ml'], '1 L': [1, 1000, 'ml'],
    '500g': [1, 500, 'g'], '1 kg': [1, 1000, 'g'], '6 x 1 L': [6, 1000, 'ml'], '6x1L': [6, 1000, 'ml'], '4 x 125 g': [4, 125, 'g'],
    'Pack 4 x 0.33L': [4, 330, 'ml'], 'Iogurte natural 125 g pack 4': [4, 125, 'g'], '6 un 200 ml': [6, 200, 'ml'],
  };
  for (const [text, [count, value, unit]] of Object.entries(cases)) {
    const p = parseSize(text);
    assert.ok(p, text);
    assert.deepStrictEqual([p.count, Math.round(p.value), p.unit], [count, value, unit], text);
  }
  assert.strictEqual(parseSize('grande'), null);
  assert.strictEqual(parseSize(null), null);
});

test('same size: equal items and per-item size within 1 %', () => {
  assert.strictEqual(sameSize('330 ml', '0,33 L'), true);
  assert.strictEqual(sameSize('1 L', '1000 ml'), true);
  assert.strictEqual(sameSize('1 L', '1,5 L'), false);
  assert.strictEqual(sameSize('1 L', '6 x 1 L'), false);
  assert.strictEqual(sameSize('500 g', '500 ml'), false);
  assert.strictEqual(sameSize('1 L', 'garrafa'), null);
});

test('multipack detection', () => {
  assert.strictEqual(isMultipack('6 x 1 L'), true);
  assert.strictEqual(isMultipack('Água Luso pack 6'), true);
  assert.strictEqual(isMultipack('1 L'), false);
  assert.strictEqual(isMultipack('Leite Mimosa meio gordo'), false);
});
