const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('the index is public (no login), aggregated, and carries no person or online price', async (t) => {
  const { db, get } = await startApp(t, { publicMode: true, users: [{ name: 'Ana Secreta' }] });
  db.prepare("INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('l','Lidl','L','Braga',41.5,-8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite')").run();
  db.prepare("INSERT INTO baskets (city, name, items, status) VALUES ('Braga', 'Cabaz', ?, 'approved')").run(JSON.stringify([{ ean: '1000000000001', qty: 2 }]));
  db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES ('ia-1-xxxxxxxx', 1, '1000000000001', 'l', 95, '2026-12-02', 'verified')").run();
  db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('1000000000001', 'Pingo Doce', '2026-12-02', 77, 't')").run();
  const res = await get('/api/index?month=2026-12');
  assert.strictEqual(res.status, 200);
  const text = await res.text();
  const body = JSON.parse(text);
  assert.deepStrictEqual(body.chains.map((c) => [c.chain, c.cost_cents, c.contents[0].median_cents]), [['Lidl', 190, 95]]);
  assert.doesNotMatch(text, /Secreta|"user|Pingo Doce|77/);
});
