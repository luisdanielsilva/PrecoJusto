const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken } = require('../src/auth');

async function login(ctx, email) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}

test('contributors see per-chain community prices; members get a teaser with nothing hidden in the answer', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('l', 'Lidl', 'Lidl', 41.5, -8.4), ('p', 'Pingo Doce', 'PD', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  db.prepare("INSERT INTO users (id, name) VALUES (50, 'x')").run();
  const day = new Date().toISOString().slice(0, 10);
  let n = 0;
  for (const [s, c] of [['l', 95], ['l', 99], ['p', 109]]) db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, 50, '5000112637922', ?, ?, ?, 'verified')").run(`cm-${++n}-xxxxxxxx`, s, c, day);
  const member = await login(ctx, 'member@example.com');
  const teaser = await (await ctx.get('/api/product/5000112637922/community', member)).text();
  const t1 = JSON.parse(teaser);
  assert.strictEqual(t1.level, 'member');
  assert.deepStrictEqual(t1.teaser, { chains: 2, prices: 3 });
  assert.doesNotMatch(teaser, /median|109|Lidl/, 'no prices or chains leak to a member');
  const contrib = await login(ctx, 'contrib@example.com');
  db.prepare("UPDATE users SET last_contribution = ? WHERE email = 'contrib@example.com'").run(new Date().toISOString());
  const full = await (await ctx.get('/api/product/5000112637922/community', contrib)).json();
  assert.deepStrictEqual(full.chains.map((c) => [c.chain, c.latest.median_cents, c.latest.n]), [['Lidl', 97], ['Pingo Doce', 109]].map(([a, b]) => [a, b, a === 'Lidl' ? 2 : 1]));
  assert.strictEqual((await ctx.get('/api/product/5000112637922/community')).status, 401, 'visitors are not logged in');
});
