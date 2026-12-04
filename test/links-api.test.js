const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { applyMatcherOutput } = require('../src/matcher/write');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };

test('the product answer carries each chain\'s state and its latest online price', async (t) => {
  const { db, post, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await post('/api/scan', { code: '5000112637922' }, A);
  let body = await (await get('/api/product/5000112637922', A)).json();
  assert.deepStrictEqual(body.links.map((l) => [l.chain, l.status, l.latest]), [['Continente', 'pending', null], ['Pingo Doce', 'pending', null]]);
  assert.strictEqual(body.matcher_enabled, false);
  applyMatcherOutput(db, { ean: '5000112637922', results: [
    { chain: 'Continente', status: 'not_found', reason: 'no EAN match' },
    { chain: 'Pingo Doce', status: 'matched', pid: '1', url: 'https://www.pingodoce.pt/p-1.html', name: 'Coca-Cola', size: null, ean_listed: null, price_cents: 99, reason: 'same brand' },
  ] }, { day: '2026-12-03' });
  db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('5000112637922', 'Pingo Doce', '2026-12-04', 95, 'tracker')").run();
  body = await (await get('/api/product/5000112637922', A)).json();
  const pd = body.links.find((l) => l.chain === 'Pingo Doce');
  assert.strictEqual(pd.status, 'matched');
  assert.deepStrictEqual(pd.latest, { day: '2026-12-04', price_cents: 95, old_price_cents: null, promo: 0 });
  assert.strictEqual(body.links.find((l) => l.chain === 'Continente').status, 'not_found');
});
