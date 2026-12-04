const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { knownEan } = require('../src/line-map');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c1', 'Continente', 'Continente Braga', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('5601234567892', 'Leite meio-gordo'), ('96385074', 'Pão de forma')").run();
  const { lastInsertRowid: rid } = db.prepare("INSERT INTO receipts (user_id, chain, day, total_cents) VALUES (1, 'Continente', '2026-12-03', 307)").run();
  db.prepare("INSERT INTO receipt_lines (receipt_id, position, text, quantity, price_cents) VALUES (?, 1, 'LEITE MG MIM 1L', 2, 178), (?, 2, 'PAO FORMA', NULL, 129), (?, 3, 'SACO', NULL, 10)").run(rid, rid, rid);
  ctx.rid = rid;
  ctx.lineIds = db.prepare('SELECT id FROM receipt_lines ORDER BY position').pluck().all();
  return ctx;
}

test('saving: confirmed lines become verified receipt prices (per item), ignored lines are skipped, the map learns', async (t) => {
  const { db, post, rid, lineIds } = await setup(t);
  const r = await post(`/api/receipt/${rid}/save`, { store_id: 'c1', lines: [{ id: lineIds[0], ean: '5601234567892' }, { id: lineIds[1], ean: '96385074' }, { id: lineIds[2], ean: null }] }, A);
  assert.deepStrictEqual(await r.json(), { saved: 2 });
  assert.deepStrictEqual(db.prepare('SELECT ean, price_cents, day, proof, status FROM purchases ORDER BY ean').all(), [
    { ean: '5601234567892', price_cents: 89, day: '2026-12-03', proof: 'receipt', status: 'verified' }, // 2 × 0,89
    { ean: '96385074', price_cents: 129, day: '2026-12-03', proof: 'receipt', status: 'verified' },
  ]);
  assert.strictEqual(knownEan(db, 'Continente', 'leite mg mim 1l'), '5601234567892');
  assert.strictEqual((await post(`/api/receipt/${rid}/save`, { store_id: 'c1', lines: [] }, A)).status, 404, 'saved only once');
});

test('another user cannot save my receipt; a store is required; product search works by name and barcode', async (t) => {
  const { post, get, rid } = await setup(t);
  assert.strictEqual((await post(`/api/receipt/${rid}/save`, { store_id: 'c1', lines: [] }, { headers: { 'Tailscale-User-Login': 'b@x' } })).status, 404);
  assert.strictEqual((await post(`/api/receipt/${rid}/save`, { store_id: 'nope', lines: [] }, A)).status, 400);
  assert.deepStrictEqual((await (await get('/api/products/search?q=leite', A)).json()).products.map((p) => p.ean), ['5601234567892']);
  assert.deepStrictEqual((await (await get('/api/products/search?q=96385074', A)).json()).products.map((p) => p.name), ['Pão de forma']);
  assert.deepStrictEqual((await (await get('/api/products/search?q=%25', A)).json()).products, []);
});
