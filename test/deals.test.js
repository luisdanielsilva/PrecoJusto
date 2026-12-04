const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken } = require('../src/auth');
const { todayLisbon } = require('../public/js/format.mjs');

async function login(ctx, email) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('only contributors post; product and store must exist; price and end date checked; posters shown by alias', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c', 'Continente', 'Continente Braga', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean, name) VALUES ('5000112637922', 'Azeite')").run();
  const member = await login(ctx, 'm@example.com');
  const deal = { ean: '5000112637922', store_id: 'c', price: '5,99', ends: inDays(5) };
  assert.strictEqual((await ctx.post('/api/deals', deal, member)).status, 403, 'a member cannot post');
  const contrib = await login(ctx, 'c@example.com');
  ctx.db.prepare("UPDATE users SET last_contribution = ?, alias = 'Poupadora' WHERE email = 'c@example.com'").run(new Date().toISOString());
  for (const [over, err] of [[{ ean: '9999999999994' }, 'unknown_product'], [{ store_id: 'x' }, 'unknown_store'], [{ price: '-1' }, 'bad_price'],
    [{ ends: inDays(-1) }, 'bad_ends'], [{ ends: inDays(61) }, 'bad_ends']]) {
    const r = await ctx.post('/api/deals', { ...deal, ...over }, contrib);
    assert.strictEqual(r.status, 400, err);
    assert.strictEqual((await r.json()).error, err);
  }
  assert.strictEqual((await ctx.post('/api/deals', { ...deal, ends: todayLisbon() }, contrib)).status, 201, 'ending today is fine');
  const list = await (await ctx.get('/api/deals', contrib)).json();
  assert.deepStrictEqual(list.deals.map((d) => [d.product, d.chain, d.price_cents, d.by]), [['Azeite', 'Continente', 599, 'Poupadora']]);
  assert.doesNotMatch(JSON.stringify(list), /@example\.com/);
});
