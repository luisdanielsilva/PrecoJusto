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
