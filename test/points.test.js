const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { orphanPoints, totals } = require('../src/points');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const B = { headers: { 'Tailscale-User-Login': 'b@x' } };

test('points only for verified prices, once per price, traceable; deleting the price removes its points', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  await ctx.post('/api/scan', { code: '5000112637922' }, A);
  let n = 0;
  const buy = async (who, cents) => (await (await ctx.post('/api/purchase', { client_id: `pt-${++n}-xxxxxxxx`, ean: '5000112637922', store_id: 's', price_cents: cents }, who)).json()).purchase;
  const a = await buy(A, 100);
  assert.strictEqual(totals(ctx.db, 1).points, 0, 'pending: no points');
  await buy(B, 100); // confirms → both verified
  assert.ok(totals(ctx.db, 1).points > 0);
  assert.ok(totals(ctx.db, 2).points > 0);
  const rows = ctx.db.prepare('SELECT purchase_id FROM points').pluck().all();
  assert.ok(rows.every((id) => ctx.db.prepare("SELECT status FROM purchases WHERE id = ?").pluck().get(id) === 'verified'));
  assert.deepStrictEqual(orphanPoints(ctx.db), []);
  require('../src/points').awardFor(ctx.db, a.id);
  assert.strictEqual(ctx.db.prepare('SELECT COUNT(*) FROM points WHERE purchase_id = ?').pluck().get(a.id), rows.filter((x) => x === a.id).length, 'not twice');
  await ctx.call('DELETE', `/api/purchase/${a.id}`, A);
  assert.strictEqual(totals(ctx.db, 1).points, 0);
  assert.deepStrictEqual(orphanPoints(ctx.db), []);
});
