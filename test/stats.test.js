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
