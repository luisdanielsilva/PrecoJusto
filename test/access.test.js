const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { accessLevel } = require('../src/access');
const { createLoginToken } = require('../src/auth');

async function login(ctx, email) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}

test('member → contributor after a verified price → member again after 30 quiet days', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const ana = await login(ctx, 'ana@example.com');
  const me = async () => (await ctx.get('/api/me', ana)).json();
  assert.strictEqual((await me()).level, 'member');
  const { id } = await me();
  ctx.db.prepare('UPDATE users SET last_contribution = ? WHERE id = ?').run(new Date().toISOString(), id);
  assert.strictEqual((await me()).level, 'contributor');
  ctx.db.prepare('UPDATE users SET last_contribution = ? WHERE id = ?').run(new Date(Date.now() - 31 * 86400000).toISOString(), id);
  assert.strictEqual((await me()).level, 'member');
});

test('levels: nobody is a visitor; the Part 1 household keeps full access', async (t) => {
  const { db } = await startApp(t);
  assert.strictEqual(accessLevel(db, null), 'visitor');
  assert.strictEqual(accessLevel(db, { id: 1, via: 'tailscale' }), 'household');
});

test('/api/me says whether you are an invited pro scanner (the phone sends GPS with label photos only then)', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const ana = await login(ctx, 'ana@example.com');
  const me = async () => (await ctx.get('/api/me', ana)).json();
  const { id, pro } = await me();
  assert.strictEqual(pro, false);
  ctx.db.prepare('UPDATE users SET is_pro = 1 WHERE id = ?').run(id);
  assert.strictEqual((await me()).pro, true);
});

test('the admin always has full access: community prices without a verified price of their own', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const { isContributorUser } = require('../src/access');
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('l', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  ctx.db.prepare("INSERT INTO users (id, name) VALUES (50, 'x')").run();
  ctx.db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES ('ad-1-xxxxxxxx', 50, '5000112637922', 'l', 99, ?, 'verified')").run(new Date().toISOString().slice(0, 10));
  const owner = await login(ctx, 'owner@example.com');
  const { id } = await (await ctx.get('/api/me', owner)).json();
  const community = async () => (await ctx.get('/api/product/5000112637922/community', owner)).json();
  assert.ok((await community()).teaser, 'a plain member gets the teaser');
  assert.strictEqual(isContributorUser(ctx.db, id), false);
  ctx.db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(id);
  assert.strictEqual((await (await ctx.get('/api/me', owner)).json()).level, 'admin');
  const c = await community();
  assert.strictEqual(c.teaser, undefined);
  assert.deepStrictEqual(c.chains.map((x) => [x.chain, x.latest.median_cents]), [['Lidl', 99]]);
  assert.strictEqual(isContributorUser(ctx.db, id), true, 'background jobs agree');
});
