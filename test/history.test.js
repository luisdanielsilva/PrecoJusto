const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const B = { headers: { 'Tailscale-User-Login': 'b@x' } };

test("the product's paid history: this product only, both users, no deleted ones, newest first", async (t) => {
  const { db, post, get, call } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('node/1', 'Lidl', 'Lidl Braga', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922'), ('96385074')").run();
  let n = 0;
  const buy = async (who, ean, day, price_cents) => (await (await post('/api/purchase', { client_id: `h-${++n}-xxxxxxxx`, ean, store_id: 'node/1', price_cents, day }, who)).json()).purchase;
  await buy(A, '5000112637922', '2026-11-01', 99);
  const gone = await buy(A, '5000112637922', '2026-11-15', 500);
  await buy(B, '5000112637922', '2026-12-01', 105);
  await buy(A, '96385074', '2026-12-02', 249);
  await call('DELETE', `/api/purchase/${gone.id}`, A);
  const body = await (await get('/api/product/5000112637922', A)).json();
  assert.deepStrictEqual(body.purchases.map((p) => [p.day, p.price_cents, p.user_name, p.store_name]),
    [['2026-12-01', 105, 'Rui', 'Lidl Braga'], ['2026-11-01', 99, 'Ana', 'Lidl Braga']]);
});
