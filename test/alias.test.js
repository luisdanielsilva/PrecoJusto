const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { checkAlias } = require('../src/alias');
const { createLoginToken } = require('../src/auth');

test('alias rules: length, characters, not email-like, blocklist', () => {
  for (const ok of ['Poupadora', 'rui_braga', 'Ana.B-92', 'Joãozinho']) assert.strictEqual(checkAlias(ok), null, ok);
  for (const bad of ['ab', 'x'.repeat(21), 'ana@mail', 'ana.pt', 'com espaço', 'Admin', 'pingo_doce', 'Prec0s'.replace('0', 'o'), null]) {
    assert.ok(checkAlias(bad), String(bad));
  }
});

async function login(ctx, email) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}

test('first login asks for an alias; it must be unique ignoring case', async (t) => {
  const ctx = await startApp(t);
  const ana = await login(ctx, 'ana.silva@example.com');
  const rui = await login(ctx, 'rui@example.com');
  let me = await (await ctx.get('/api/me', ana)).json();
  assert.strictEqual(me.needs_alias, true);
  assert.doesNotMatch(JSON.stringify(me), /ana\.silva/);
  assert.strictEqual((await ctx.post('/api/me/alias', { alias: 'Poupadora' }, ana)).status, 200);
  const taken = await ctx.post('/api/me/alias', { alias: 'POUPADORA' }, rui);
  assert.strictEqual(taken.status, 400);
  assert.match((await taken.json()).message, /já existe/);
  me = await (await ctx.get('/api/me', ana)).json();
  assert.deepStrictEqual([me.name, me.alias, me.needs_alias], ['Poupadora', 'Poupadora', false]);
});

test('audit: no API answer to one user contains another user\'s email (or its local part)', async (t) => {
  const ctx = await startApp(t);
  const ana = await login(ctx, 'ana@example.com');
  const rui = await login(ctx, 'rui.secret@example.com');
  await ctx.post('/api/me/alias', { alias: 'Poupadora' }, ana);
  await ctx.post('/api/me/alias', { alias: 'Rui_B' }, rui);
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  await ctx.post('/api/scan', { code: '5000112637922' }, rui);
  await ctx.post('/api/purchase', { client_id: 'audit-xxxxxxxx', ean: '5000112637922', store_id: 's', price_cents: 100 }, rui);
  const paths = ['/api/me', '/api/users', '/api/recent', '/api/product/5000112637922', '/api/stores', '/api/basket', '/api/basket/cost', '/api/settings', '/api/health/details'];
  for (const p of paths) {
    const text = await (await ctx.get(p, ana)).text();
    assert.doesNotMatch(text, /rui\.secret/, `${p} leaks the other user's email`);
  }
  const recent = await (await ctx.get('/api/recent', ana)).json();
  assert.strictEqual(recent.purchases[0].user_name, 'Rui_B');
});
