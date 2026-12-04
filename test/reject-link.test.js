const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { applyMatcherOutput } = require('../src/matcher/write');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const EAN = '5000112637922';
const match = (pid) => ({ ean: EAN, results: [{ chain: 'Pingo Doce', status: 'matched', pid, url: `https://www.pingodoce.pt/p-${pid}.html`, name: `Produto ${pid}`, size: null, ean_listed: null, price_cents: 99, reason: 'same brand' }] });

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await ctx.post('/api/scan', { code: EAN }, A);
  applyMatcherOutput(ctx.db, match('111'), { day: '2026-12-03' });
  ctx.db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', '2026-12-04', 95, 'tracker')").run(EAN);
  return ctx;
}

test('"Produto errado?" undoes the match, deletes its online prices and remembers who rejected it', async (t) => {
  const { db, post } = await setup(t);
  const res = await post(`/api/product/${EAN}/link/${encodeURIComponent('Pingo Doce')}/reject`, null, A);
  assert.strictEqual(res.status, 200);
  const link = db.prepare("SELECT status, pid, note FROM chain_links WHERE ean = ? AND chain = 'Pingo Doce'").get(EAN);
  assert.strictEqual(link.status, 'not_found');
  assert.strictEqual(link.pid, null);
  assert.match(link.note, /rejeitado por Ana \(era Produto 111\)/);
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM online_prices WHERE chain = 'Pingo Doce'").pluck().get(), 0);
});

test('the matcher can never save the rejected product again, but another one is fine', async (t) => {
  const { db, post } = await setup(t);
  await post(`/api/product/${EAN}/link/${encodeURIComponent('Pingo Doce')}/reject`, null, A);
  db.prepare("UPDATE chain_links SET status = 'pending' WHERE chain = 'Pingo Doce'").run(); // e.g. "search again"
  let r = applyMatcherOutput(db, match('111'));
  assert.match(r.rejected[0].error, /was rejected by a person before/);
  r = applyMatcherOutput(db, match('222'));
  assert.strictEqual(r.applied.length, 1);
});

test('rejecting something that is not matched is refused; unknown link 404; needs a user', async (t) => {
  const { post } = await setup(t);
  assert.strictEqual((await post(`/api/product/${EAN}/link/Continente/reject`, null, A)).status, 409);
  assert.strictEqual((await post(`/api/product/${EAN}/link/Lidl/reject`, null, A)).status, 404);
  assert.strictEqual((await post(`/api/product/${EAN}/link/${encodeURIComponent('Pingo Doce')}/reject`)).status, 401);
});
