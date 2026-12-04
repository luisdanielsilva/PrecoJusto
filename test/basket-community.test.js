const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { setBasketItem } = require('../src/basket');
const { basketCost } = require('../src/basket-cost');

const T = '2026-12-04';
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('l', 'Lidl', 'Lidl', 41.5, -8.4), ('c', 'Continente', 'C', 41.5, -8.4), ('p', 'Pingo Doce', 'PD', 41.5, -8.4)").run();
  for (const [ean, c, p] of [['1000000000001', 100, 110], ['1000000000002', 200, 190]]) {
    db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, `P${ean.slice(-1)}`);
    setBasketItem(db, 1, ean, 'add');
    db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Continente', ?, ?, 't')").run(ean, T, c);
    db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', ?, ?, 't')").run(ean, T, p);
  }
  let n = 0;
  ctx.verified = (ean, store, cents) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, 2, ?, ?, ?, ?, 'verified')").run(`bc-${++n}-xxxxxxxx`, ean, store, cents, T);
  return ctx;
}

test('online only, community only (adds Lidl), and mixed: each price says where it came from', async (t) => {
  const { db, verified } = await setup(t);
  const online = basketCost(db, 1, { today: T });
  assert.deepStrictEqual(online.chains.map((c) => [c.chain, c.total_cents]), [['Continente', 300], ['Pingo Doce', 300]]);
  verified('1000000000001', 'l', 80); verified('1000000000002', 'l', 180);   // Lidl: community only
  verified('1000000000001', 'c', 95);                                         // Continente: one community price
  const mixed = basketCost(db, 1, { today: T, community: true });
  const by = Object.fromEntries(mixed.chains.map((c) => [c.chain, c]));
  assert.strictEqual(by.Lidl.total_cents, 260);
  assert.deepStrictEqual(by.Lidl.sources, { online: 0, community: 2 });
  assert.strictEqual(by.Continente.total_cents, 295, 'community 0,95 preferred over online 1,00');
  assert.deepStrictEqual(by.Continente.sources, { online: 1, community: 1 });
  assert.deepStrictEqual(mixed.cheapest, { chain: 'Lidl', saves_cents: 35, vs: 'Continente' });
  assert.strictEqual(mixed.source, 'mixed');
});
