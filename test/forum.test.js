const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken } = require('../src/auth');

async function login(ctx, email, contributor) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  if (contributor) ctx.db.prepare('UPDATE users SET last_contribution = ?, alias = ? WHERE email = ?').run(new Date().toISOString(), contributor, email);
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}

test('deal comments and forum: contributors only, length limits, aliases, never an email', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c', 'Continente', 'C', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean, name) VALUES ('5000112637922', 'Azeite')").run();
  const ana = await login(ctx, 'ana@example.com', 'Poupadora');
  const member = await login(ctx, 'm@example.com', null);
  const dealId = (await (await ctx.post('/api/deals', { ean: '5000112637922', store_id: 'c', price_cents: 599, ends: new Date(Date.now() + 86400000).toISOString().slice(0, 10) }, ana)).json()).deal.id;
  assert.strictEqual((await ctx.post(`/api/deals/${dealId}/comments`, { body: 'Confirmo, comprei hoje.' }, ana)).status, 201);
  assert.strictEqual((await ctx.post(`/api/deals/${dealId}/comments`, { body: 'x'.repeat(1001) }, ana)).status, 400);
  assert.strictEqual((await ctx.post(`/api/deals/${dealId}/comments`, { body: 'oi' }, member)).status, 403);
  const c = await (await ctx.get(`/api/deals/${dealId}/comments`, ana)).text();
  assert.match(c, /"by":"Poupadora"/);
  assert.doesNotMatch(c, /@example\.com/);
  const th = await (await ctx.post('/api/forum', { title: 'Onde há azeite barato?', body: 'Alguém viu promoções esta semana?' }, ana)).json();
  assert.strictEqual((await ctx.post('/api/forum', { title: 'ab', body: 'x' }, ana)).status, 400);
  await ctx.post(`/api/forum/${th.id}`, { body: 'No Lidl a 5,49 €.' }, ana);
  const list = await (await ctx.get('/api/forum', ana)).json();
  assert.deepStrictEqual(list.threads.map((x) => [x.title, x.posts, x.by]), [['Onde há azeite barato?', 2, 'Poupadora']]);
  const one = await (await ctx.get(`/api/forum/${th.id}`, ana)).json();
  assert.deepStrictEqual(one.posts.map((p) => p.body), ['Alguém viu promoções esta semana?', 'No Lidl a 5,49 €.']);
  assert.strictEqual((await ctx.get('/api/forum', member)).status, 403);
});
