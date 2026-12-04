const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { usualBasket, setBasketItem } = require('../src/basket');

const TODAY = '2026-12-04';
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  for (const [ean, name] of [['1000000000001', 'Leite'], ['1000000000002', 'Pão'], ['1000000000003', 'Azeite'], ['1000000000004', 'Café']]) db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, name);
  let n = 0;
  ctx.buy = (user, ean, day) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, ?, ?, 's', 100, ?)").run(`b-${++n}-xxxxxxxx`, user, ean, day);
  return ctx;
}
const names = (items) => items.map((i) => i.name);

test('bought at least twice in the last 90 days; each person has their own basket', async (t) => {
  const { db, buy } = await setup(t);
  buy(1, '1000000000001', '2026-11-01'); buy(1, '1000000000001', '2026-12-01');          // Leite ×2 → in
  buy(1, '1000000000002', '2026-11-20');                                                  // Pão ×1 → out
  buy(1, '1000000000003', '2026-08-01'); buy(1, '1000000000003', '2026-12-02');          // Azeite: one is older than 90 days → out
  buy(2, '1000000000004', '2026-11-01'); buy(2, '1000000000004', '2026-11-15');          // Rui's Café
  assert.deepStrictEqual(names(usualBasket(db, 1, { today: TODAY })), ['Leite']);
  assert.deepStrictEqual(names(usualBasket(db, 2, { today: TODAY })), ['Café']);
});

test('a removal sticks after new purchases; a manual add appears; deleted purchases do not count', async (t) => {
  const { db, buy } = await setup(t);
  buy(1, '1000000000001', '2026-11-01'); buy(1, '1000000000001', '2026-12-01');
  setBasketItem(db, 1, '1000000000001', 'remove');
  buy(1, '1000000000001', '2026-12-03');
  assert.deepStrictEqual(names(usualBasket(db, 1, { today: TODAY })), []);
  setBasketItem(db, 1, '1000000000002', 'add');
  assert.deepStrictEqual(usualBasket(db, 1, { today: TODAY }).map((i) => [i.name, i.source]), [['Pão', 'manual']]);
  buy(1, '1000000000003', '2026-11-01'); buy(1, '1000000000003', '2026-12-01');
  db.prepare("UPDATE purchases SET deleted_at = '2026-12-04T00:00:00Z' WHERE ean = '1000000000003' AND day = '2026-12-01'").run();
  assert.deepStrictEqual(names(usualBasket(db, 1, { today: TODAY })), ['Pão']);
});

test('API: get, add, remove; bad action 400; unknown product 404', async (t) => {
  const { get, post } = await setup(t);
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  assert.deepStrictEqual((await (await get('/api/basket', A)).json()).items, []);
  assert.deepStrictEqual(names((await (await post('/api/basket/1000000000004', { action: 'add' }, A)).json()).items), ['Café']);
  assert.deepStrictEqual((await (await post('/api/basket/1000000000004', { action: 'remove' }, A)).json()).items, []);
  assert.strictEqual((await post('/api/basket/1000000000004', { action: 'x' }, A)).status, 400);
  assert.strictEqual((await post('/api/basket/9999999999999', { action: 'add' }, A)).status, 404);
});

test('recurring spend: each item\'s total, average and last price in 90 days; most bought first; pace per month', async (t) => {
  const { basketSpend } = require('../src/basket');
  const { db } = await setup(t);
  let n = 0;
  const buyAt = (ean, day, cents) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, 1, ?, 's', ?, ?)").run(`sp-${++n}-xxxxxxxx`, ean, cents, day);
  buyAt('1000000000001', '2026-08-01', 500);                                                   // Leite: older than 90 days, not counted
  buyAt('1000000000001', '2026-10-01', 95); buyAt('1000000000001', '2026-11-01', 99); buyAt('1000000000001', '2026-12-01', 105);
  buyAt('1000000000003', '2026-11-10', 699); buyAt('1000000000003', '2026-12-02', 749);       // Azeite ×2
  const items = usualBasket(db, 1, { today: TODAY });
  assert.deepStrictEqual(items.map((i) => [i.name, i.times, i.spent_cents, i.avg_cents, i.last_cents]),
    [['Leite', 3, 299, 100, 105], ['Azeite', 2, 1448, 724, 749]]);
  assert.deepStrictEqual(basketSpend(items), { days: 90, spent_cents: 1747, per_month_cents: 582 });
  assert.deepStrictEqual(basketSpend([]), { days: 90, spent_cents: 0, per_month_cents: 0 });
});
