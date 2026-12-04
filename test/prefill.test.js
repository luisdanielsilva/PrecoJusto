const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('prefill only from the same chain and only from the last 2 days', async () => {
  const { prefillFor } = await import('../public/js/prefill.mjs');
  const links = [
    { chain: 'Pingo Doce', status: 'matched', latest: { day: '2026-12-03', price_cents: 99, promo: 1 } },
    { chain: 'Continente', status: 'matched', latest: { day: '2026-12-01', price_cents: 95, promo: 0 } },
    { chain: 'Lidl', status: 'pending', latest: null },
  ];
  assert.deepStrictEqual(prefillFor(links, 'Pingo Doce', '2026-12-04'), { price_cents: 99, day: '2026-12-03', promo: true, chain: 'Pingo Doce' });
  assert.strictEqual(prefillFor(links, 'Continente', '2026-12-04'), null, '3 days old');
  assert.strictEqual(prefillFor(links, 'Lidl', '2026-12-04'), null);
  assert.strictEqual(prefillFor(links, 'Aldi', '2026-12-04'), null, 'another chain never prefills');
  assert.strictEqual(prefillFor(links, 'Pingo Doce', '2026-01-01'), null, 'a price from the future of "today" is not used');
  assert.strictEqual(prefillFor([{ chain: 'Pingo Doce', status: 'matched', latest: { day: '2026-12-31', price_cents: 1 } }], 'Pingo Doce', '2027-01-01').day, '2026-12-31');
});

test('the purchase records whether the prefilled price was accepted unchanged', async (t) => {
  const { db, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('node/1', 'Pingo Doce', 'PD', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  const base = { ean: '5000112637922', store_id: 'node/1', price_cents: 99 };
  await post('/api/purchase', { ...base, client_id: 'pf-1-xxxxxxxx', prefill_accepted: true }, A);
  await post('/api/purchase', { ...base, client_id: 'pf-2-xxxxxxxx', prefill_accepted: false }, A);
  await post('/api/purchase', { ...base, client_id: 'pf-3-xxxxxxxx' }, A);
  assert.deepStrictEqual(db.prepare('SELECT prefill_accepted FROM purchases ORDER BY id').pluck().all(), [1, 0, null]);
});
