const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  ctx.A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  await ctx.post('/api/scan', { code: '5000112637922' }, ctx.A);
  let n = 0;
  ctx.buy = async (cents) => (await ctx.post('/api/purchase', { client_id: `ol-${++n}-xxxxxxxx`, ean: '5000112637922', store_id: 's', price_cents: cents }, ctx.A)).json();
  return ctx;
}

test('a typo like 8,90 € for a 0,89 € product is flagged; normal prices are not', async (t) => {
  const { buy, db } = await setup(t);
  for (const c of [89, 92, 87]) assert.strictEqual((await buy(c)).flagged, false);
  const typo = await buy(890);
  assert.strictEqual(typo.flagged, true);
  assert.strictEqual(typo.purchase.status, 'flagged');
  assert.match(typo.purchase.status_reason, /outlier: 890 vs median 89/);
  assert.strictEqual((await buy(9)).flagged, true, 'a tenth of the price too');
  assert.strictEqual((await buy(99)).flagged, false);
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM purchases WHERE status = 'flagged'").pluck().get(), 2);
});

test('products with no median (fewer than 3 prices) are never flagged', async (t) => {
  const { buy } = await setup(t);
  assert.strictEqual((await buy(89)).flagged, false);
  assert.strictEqual((await buy(890)).flagged, false);
});

test('online prices count towards the median', async (t) => {
  const { buy, db } = await setup(t);
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('5000112637922', 'Pingo Doce', date('now', '-1 day', ?), 100, 't')").run(`-${d.slice(-1)} days`);
  assert.strictEqual((await buy(1000)).flagged, true);
});
