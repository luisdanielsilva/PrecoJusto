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

test('bought at least twice, ever (not only the last 90 days); each person has their own basket', async (t) => {
  const { db, buy } = await setup(t);
  buy(1, '1000000000001', '2026-11-01'); buy(1, '1000000000001', '2026-12-01');          // Leite ×2 → in
  buy(1, '1000000000002', '2026-11-20');                                                  // Pão ×1 → out
  buy(1, '1000000000003', '2025-08-01'); buy(1, '1000000000003', '2026-12-02');          // Azeite: one over a year ago → still in
  buy(2, '1000000000004', '2026-11-01'); buy(2, '1000000000004', '2026-11-15');          // Rui's Café
  assert.deepStrictEqual(names(usualBasket(db, 1, { today: TODAY })).sort(), ['Azeite', 'Leite']);
  assert.deepStrictEqual(names(usualBasket(db, 1, { today: TODAY, days: 90 })), ['Leite'], 'a window can still be asked for');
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

test('API: the basket can no longer be edited by hand (always the top 20)', async (t) => {
  const { get, post } = await setup(t);
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  assert.deepStrictEqual((await (await get('/api/basket', A)).json()).items, []);
  assert.strictEqual((await post('/api/basket/1000000000004', { action: 'add' }, A)).status, 404);
});

test('top 20 only, most bought first', async (t) => {
  const { db } = await setup(t);
  let n = 0;
  for (let k = 0; k < 25; k++) {
    const ean = String(2000000000000 + k);
    db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, `P${k}`);
    for (let x = 0; x < 2 + (k % 3); x++) db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, 1, ?, 's', 100, '2026-12-01')").run(`t-${++n}-xxxxxxxx`, ean);
  }
  const items = usualBasket(db, 1, { today: TODAY });
  assert.strictEqual(items.length, 20);
  assert.ok(items.every((i, k) => k === 0 || items[k - 1].times >= i.times));
});

test('target price: the cheapest ever (yours, or a verified community price by chain only) against your latest', async (t) => {
  const { basketTargets, basketTotals } = require('../src/basket');
  const { db, get } = await setup(t);
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('r', 'Recheio', 'Recheio', 41.5, -8.4)").run();
  let n = 0;
  const buyAt = (user, ean, day, cents, store = 's', status = 'pending') => db.prepare('INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, ?, ?, ?, ?, ?)').run(`tg-${++n}-xxxxxxxx`, user, ean, store, cents, day, status);
  buyAt(1, '1000000000001', '2026-05-01', 89, 'r');                 // Leite: your cheapest ever, older than 90 days
  buyAt(1, '1000000000001', '2026-11-01', 99); buyAt(1, '1000000000001', '2026-12-01', 105);
  buyAt(1, '1000000000003', '2026-11-10', 749); buyAt(1, '1000000000003', '2026-12-02', 699);   // Azeite: latest is the cheapest
  buyAt(2, '1000000000003', '2026-12-01', 649, 'r', 'verified');   // Rui saw it cheaper, verified
  buyAt(2, '1000000000001', '2026-12-01', 50, 'r', 'pending');     // not verified: doesn't count
  const items = basketTargets(db, 1, usualBasket(db, 1, { today: TODAY }));
  const leite = items.find((i) => i.name === 'Leite');
  assert.deepStrictEqual(leite.target, { price_cents: 89, source: 'mine', store: 'Recheio', day: '2026-05-01' });
  assert.strictEqual(leite.recent.price_cents, 105);
  assert.strictEqual(leite.diff_cents, 16);
  assert.strictEqual(leite.diff_pct, 18);
  const azeite = items.find((i) => i.name === 'Azeite');
  assert.deepStrictEqual(azeite.target, { price_cents: 649, source: 'community', chain: 'Recheio' }, 'no store, person or day');
  assert.strictEqual(azeite.diff_cents, 50);
  assert.deepStrictEqual(basketTotals(items), { items: 2, recent_cents: 804, target_cents: 738, diff_cents: 66, at_target: 0 });
  assert.deepStrictEqual(azeite.chains.map((c) => [c.chain, c.price_cents, c.mine]), [['Recheio', 649, 0], ['Lidl', 699, 1]], 'latest price at each chain, cheapest first');
  assert.deepStrictEqual(leite.chains.map((c) => [c.chain, c.price_cents]), [['Lidl', 105], ['Recheio', 89]].sort((a, b) => a[1] - b[1]), 'Rui\u2019s unverified 0,50 € is not used');
  const api = await (await get('/api/basket', { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.strictEqual(api.totals.diff_cents, 66);
});

test('recurring spend: each item\'s total and average in 90 days (times bought: ever); most bought first; pace per month', async (t) => {
  const { basketSpend } = require('../src/basket');
  const { db } = await setup(t);
  let n = 0;
  const buyAt = (ean, day, cents) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, 1, ?, 's', ?, ?)").run(`sp-${++n}-xxxxxxxx`, ean, cents, day);
  buyAt('1000000000001', '2026-08-01', 500);                                                   // Leite: older than 90 days: counts as bought, not as spend
  buyAt('1000000000001', '2026-10-01', 95); buyAt('1000000000001', '2026-11-01', 99); buyAt('1000000000001', '2026-12-01', 105);
  buyAt('1000000000003', '2026-11-10', 699); buyAt('1000000000003', '2026-12-02', 749);       // Azeite ×2
  const items = usualBasket(db, 1, { today: TODAY });
  assert.deepStrictEqual(items.map((i) => [i.name, i.times, i.spent_cents, i.avg_cents, i.last_cents]),
    [['Leite', 4, 299, 100, 105], ['Azeite', 2, 1448, 724, 749]]);
  assert.deepStrictEqual(basketSpend(items), { days: 90, spent_cents: 1747, per_month_cents: 582 });
  assert.deepStrictEqual(basketSpend([]), { days: 90, spent_cents: 0, per_month_cents: 0 });
});
