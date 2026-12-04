const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { basketCost } = require('../src/basket-cost');
const { setBasketItem } = require('../src/basket');

const TODAY = '2026-12-04';
async function setup(t, n) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }] });
  for (let i = 1; i <= n; i++) {
    ctx.db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(`100000000000${i}`, `P${i}`);
    setBasketItem(ctx.db, 1, `100000000000${i}`, 'add');
  }
  ctx.price = (i, chain, cents, day = TODAY) => ctx.db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, ?, ?, ?, 'tracker')").run(`100000000000${i}`, chain, day, cents);
  return ctx;
}

test('complete basket at both chains: totals and the cheapest', async (t) => {
  const { db, price } = await setup(t, 3);
  [[100, 110], [200, 190], [300, 330]].forEach(([c, p], k) => { price(k + 1, 'Continente', c); price(k + 1, 'Pingo Doce', p); });
  const r = basketCost(db, 1, { today: TODAY });
  assert.deepStrictEqual(r.chains.map((c) => [c.chain, c.total_cents, c.comparable]), [['Continente', 600, true], ['Pingo Doce', 630, true]]);
  assert.deepStrictEqual(r.cheapest, { chain: 'Continente', saves_cents: 30, vs: 'Pingo Doce' });
});

test('missing items are listed; a chain below 80 % is not compared; old prices do not count', async (t) => {
  const { db, price } = await setup(t, 5);
  for (let i = 1; i <= 5; i++) price(i, 'Continente', 100);
  for (let i = 1; i <= 3; i++) price(i, 'Pingo Doce', 90);   // 3 of 5 = 60 % → not compared
  price(4, 'Pingo Doce', 90, '2026-12-01');                    // 3 days old → missing
  const r = basketCost(db, 1, { today: TODAY });
  const pd = r.chains.find((c) => c.chain === 'Pingo Doce');
  assert.strictEqual(pd.comparable, false);
  assert.deepStrictEqual(pd.missing.map((m) => m.name), ['P4', 'P5']);
  assert.strictEqual(r.cheapest, null, 'only one chain can be compared');
});

test('compared on the items both chains have, so a missing expensive item does not win', async (t) => {
  const { db, price } = await setup(t, 5);
  for (let i = 1; i <= 5; i++) price(i, 'Continente', i === 5 ? 1000 : 100); // item 5 is expensive
  for (let i = 1; i <= 4; i++) price(i, 'Pingo Doce', 120);                   // 4 of 5 = 80 %, no item 5
  const r = basketCost(db, 1, { today: TODAY });
  assert.strictEqual(r.common_items, 4);
  assert.deepStrictEqual(r.cheapest, { chain: 'Continente', saves_cents: 80, vs: 'Pingo Doce' }); // 400 vs 480
});

test('empty basket: nothing compared', async (t) => {
  const { db } = await setup(t, 0);
  const r = basketCost(db, 1, { today: TODAY });
  assert.strictEqual(r.items, 0);
  assert.strictEqual(r.cheapest, null);
});
