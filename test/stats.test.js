const { test } = require('node:test');
const assert = require('node:assert');

test('paid stats: last, lowest, 12-month average (fixed data, checked by hand)', async () => {
  const { paidStats } = await import('../public/js/stats.mjs');
  const purchases = [
    { id: 1, day: '2025-11-01', price_cents: 79, store_name: 'Lidl' },        // lowest, but older than 12 months
    { id: 2, day: '2026-03-10', price_cents: 99, store_name: 'Pingo Doce' },
    { id: 3, day: '2026-09-02', price_cents: 109, store_name: 'Continente' },
    { id: 4, day: '2026-12-01', price_cents: 105, store_name: 'Pingo Doce' },
    { id: 5, day: '2026-12-01', price_cents: 101, store_name: 'Lidl' },       // same day, later id → last
  ];
  const s = paidStats(purchases, '2026-12-04');
  assert.deepStrictEqual(s.last, { price_cents: 101, day: '2026-12-01', store_name: 'Lidl' });
  assert.deepStrictEqual(s.lowest, { price_cents: 79, day: '2025-11-01', store_name: 'Lidl' });
  // (99 + 109 + 105 + 101) / 4 = 103.5 → 104
  assert.strictEqual(s.average_12m, 104);
  assert.strictEqual(s.count_12m, 4);
  assert.strictEqual(paidStats([], '2026-12-04'), null);
});

test('a deleted purchase never reaches the stats (the server leaves it out)', async (t) => {
  const { startApp } = require('./helpers');
  const { paidStats } = await import('../public/js/stats.mjs');
  const { db, post, get, call } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('node/1', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  await post('/api/purchase', { client_id: 'st-1-xxxxxxxx', ean: '5000112637922', store_id: 'node/1', price_cents: 100, day: '2026-12-01' }, A);
  const bad = (await (await post('/api/purchase', { client_id: 'st-2-xxxxxxxx', ean: '5000112637922', store_id: 'node/1', price_cents: 1, day: '2026-12-02' }, A)).json()).purchase;
  await call('DELETE', `/api/purchase/${bad.id}`, A);
  const { purchases } = await (await get('/api/product/5000112637922', A)).json();
  const s = paidStats(purchases, '2026-12-04');
  assert.strictEqual(s.lowest.price_cents, 100);
  assert.strictEqual(s.last.price_cents, 100);
});

function series(fromDay, n, price, extra = {}) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ chain: 'Pingo Doce', day: new Date(new Date(`${fromDay}T12:00:00Z`).getTime() + i * 86400000).toISOString().slice(0, 10), price_cents: price, promo: 0, ...extra });
  return out;
}

test('trend: up, down, equal, not enough history, promotions ignored, no current price', async () => {
  const { trend } = await import('../public/js/stats.mjs');
  const today = '2026-12-04';
  // 150–210 days before 2026-12-04 is 2026-05-08 … 2026-07-07
  const past = series('2026-06-01', 10, 100);
  assert.deepStrictEqual(trend([...past, { chain: 'Pingo Doce', day: today, price_cents: 121, promo: 0 }], 'Pingo Doce', today),
    { status: 'ok', current_cents: 121, before_cents: 100, pct: 21, direction: 'up' });
  assert.strictEqual(trend([...past, { chain: 'Pingo Doce', day: today, price_cents: 90, promo: 0 }], 'Pingo Doce', today).pct, -10);
  assert.strictEqual(trend([...past, { chain: 'Pingo Doce', day: '2026-12-03', price_cents: 100, promo: 0 }], 'Pingo Doce', today).direction, 'same');
  assert.deepStrictEqual(trend([...series('2026-06-01', 4, 100), { chain: 'Pingo Doce', day: today, price_cents: 121 }], 'Pingo Doce', today),
    { status: 'not_enough_history', current_cents: 121, samples: 4 });
  // a 50 % promotion week in the window doesn't drag the median down
  const withPromo = [...past, ...series('2026-06-20', 7, 50, { promo: 1 }), { chain: 'Pingo Doce', day: today, price_cents: 110, promo: 0 }];
  assert.strictEqual(trend(withPromo, 'Pingo Doce', today).before_cents, 100);
  assert.strictEqual(trend([...past, { chain: 'Pingo Doce', day: '2026-12-01', price_cents: 110 }], 'Pingo Doce', today).status, 'no_current_price');
  assert.strictEqual(trend(past, 'Continente', today).status, 'no_current_price');
});
