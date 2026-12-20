// Price per kg / litre / unit from the size text (public/js/unit-price.mjs), checked on the real products of the
// owner's first shopping trip.
const { test } = require('node:test');
const assert = require('node:assert');
const up = () => import('../public/js/unit-price.mjs');

test('sizes from the real products', async () => {
  const { parseQuantity } = await up();
  const q = (quantity, name) => { const r = parseQuantity(quantity, name); return r && [r.kind, Math.round(r.amount * 1000) / 1000, r.count]; };
  assert.deepStrictEqual(q('200 g'), ['kg', 0.2, 1]);
  assert.deepStrictEqual(q('400 g (2 x 200 g)'), ['kg', 0.4, 2]);
  assert.deepStrictEqual(q('248g'), ['kg', 0.248, 1]);
  assert.deepStrictEqual(q('1 litro'), ['l', 1, 1]);
  assert.deepStrictEqual(q('0,5L'), ['l', 0.5, 1]);
  assert.deepStrictEqual(q('25 cl'), ['l', 0.25, 1]);
  assert.deepStrictEqual(q('750 ml'), ['l', 0.75, 1]);
  assert.deepStrictEqual(q('1,75L', 'Coca-Cola Pack 2'), ['l', 3.5, 2], 'a pack of two 1,75 L bottles');
  assert.deepStrictEqual(q('6 pack', 'Cidra'), ['un', 6, 6]);
  assert.deepStrictEqual(q(null, 'Sidra Somersby 33cl'), ['l', 0.33, 1]);
  assert.deepStrictEqual(q(null, 'Um Bongo 8 Fruits 1 L'), ['l', 1, 1]);
  assert.deepStrictEqual(q(null, 'CAFÉ NICOLA MUNDI 10 CAPS'), ['un', 10, 10]);
  assert.deepStrictEqual(q('30L', 'Sacos Lixo 40Unidades'), ['un', 40, 40], 'bin bags: 40 bags, not 30 litres');
  assert.deepStrictEqual(q('6x33cl'), ['l', 1.98, 6]);
  assert.strictEqual(q(null, "Lay's Camponesas"), null);
  assert.strictEqual(q(null, 'Super Bock'), null);
  assert.strictEqual(q(null, 'Leite 1,5 % gordura'), null, 'a percentage is not a size');
});

test('unit prices and their format', async () => {
  const { parseQuantity, unitPrice, formatUnitPrice: f } = await up();
  const formatUnitPrice = (u) => f(u).replace(/\s/g, ' '); // the euro sign follows a non-breaking space
  assert.strictEqual(formatUnitPrice(unitPrice(279, parseQuantity('200 g'))), '13,95 €/kg');
  assert.strictEqual(formatUnitPrice(unitPrice(449, parseQuantity('1,75L', 'Coca-Cola Pack 2'))), '1,28 €/L');
  assert.strictEqual(formatUnitPrice(unitPrice(202, parseQuantity(null, 'Nicola 10 CAPS'))), '0,20 €/un.');
  assert.strictEqual(unitPrice(100, parseQuantity('1 un')), null, 'one piece: the price is the unit price');
  assert.strictEqual(unitPrice(100, null), null);
});

test('a price against your earlier ones', async () => {
  const { compareToHistory } = await up();
  const h = [{ price_cents: 249, day: '2026-11-01' }, { price_cents: 279, day: '2026-11-20' }];
  assert.strictEqual(compareToHistory(229, h).status, 'lowest');
  assert.strictEqual(compareToHistory(249, h).status, 'same_lowest');
  assert.strictEqual(compareToHistory(259, h).status, 'between');
  assert.strictEqual(compareToHistory(279, h).status, 'same_highest');
  assert.strictEqual(compareToHistory(299, h).status, 'highest');
  assert.strictEqual(compareToHistory(299, []).status, 'first');
  assert.strictEqual(compareToHistory(249, [{ price_cents: 249 }]).status, 'same');
  assert.strictEqual(compareToHistory(229, h).lowest.price_cents, 249);
});


test('a size with the letter O where a digit belongs is not valid; an O inside a word is', async () => {
  const { badSize } = await up();
  for (const s of ['O,75', 'o.5 kg', '1O0 g', '0,7O L', 'O.75L']) assert.strictEqual(badSize(s), true, s);
  for (const s of ['0,75 L', '10 rolos', '12 oz', '6 x 1 L', '10 caps', 'Pack 2', '1 lote', '', null]) assert.strictEqual(badSize(s), false, String(s));
});
