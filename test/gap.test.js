const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { onlineVsShelf } = require('../src/gap');

test('pairs only same product, same chain, same day; summary and worst cases', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s/pd', 'Pingo Doce', 'PD', 41.5, -8.4), ('s/lidl', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite'), ('1000000000002', 'Pão')").run();
  const op = db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', ?, ?, 'tracker')");
  op.run('1000000000001', '2026-12-01', 100); op.run('1000000000001', '2026-12-02', 100); op.run('1000000000002', '2026-12-01', 200);
  const buy = db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, 1, ?, ?, ?, ?)");
  buy.run('g1-xxxxxxxx', '1000000000001', 's/pd', 100, '2026-12-01');   // equal
  buy.run('g2-xxxxxxxx', '1000000000001', 's/pd', 110, '2026-12-02');   // +10 %
  buy.run('g3-xxxxxxxx', '1000000000002', 's/pd', 180, '2026-12-01');   // −10 %
  buy.run('g4-xxxxxxxx', '1000000000001', 's/lidl', 90, '2026-12-01');  // another chain: not a pair
  buy.run('g5-xxxxxxxx', '1000000000001', 's/pd', 100, '2026-12-03');   // no online price that day: not a pair
  const r = onlineVsShelf(db);
  assert.strictEqual(r.summary.pairs, 3);
  assert.strictEqual(r.summary.equal_share, 33.3);
  assert.strictEqual(r.summary.differing_share, 66.7);
  assert.strictEqual(r.summary.avg_diff_cents, -3); // (0 + 10 − 20) / 3
  assert.strictEqual(r.summary.avg_abs_pct, 6.7);
  assert.strictEqual(r.enough, false);
  assert.deepStrictEqual(r.worst.map((w) => w.pct).slice(0, 2).map(Math.abs), [10, 10]);
});
