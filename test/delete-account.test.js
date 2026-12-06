const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { deleteAccount, userTables } = require('../src/delete-account');
const { createLoginToken } = require('../src/auth');
const { setBasketItem } = require('../src/basket');

test('after deleting, no row refers to the person except anonymised prices', async (t) => {
  const ctx = await startApp(t);
  const { db } = ctx;
  const token = createLoginToken(db, 'ana@example.com');
  const cookie = (await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' }))
    .headers.get('set-cookie').split(';')[0];
  const A = { headers: { cookie } };
  await ctx.post('/api/me/alias', { alias: 'Poupadora' }, A);
  const me = await (await ctx.get('/api/me', A)).json();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  await ctx.post('/api/scan', { code: '5000112637922' }, A);
  await ctx.post('/api/purchase', { client_id: 'del-1-xxxxxxxx', ean: '5000112637922', store_id: 's', price_cents: 105 }, A);
  setBasketItem(db, me.id, '5000112637922', 'add');
  db.prepare("INSERT INTO notification_settings (user_id, channel, enabled) VALUES (?, 'weekly', 0)").run(me.id);
  db.prepare("INSERT INTO email_log (user_id, kind, key) VALUES (?, 'weekly', '2026-W49')").run(me.id);

  assert.strictEqual((await ctx.post('/api/me/delete', { confirm: 'sim' }, A)).status, 400, 'needs the word');
  const res = await ctx.post('/api/me/delete', { confirm: 'APAGAR' }, A);
  assert.strictEqual(res.status, 200);
  for (const table of userTables(db)) {
    assert.strictEqual(db.prepare(`SELECT COUNT(*) FROM "${table}" WHERE user_id = ?`).pluck().get(me.id), 0, table);
  }
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM users WHERE id = ? OR email = ? OR alias = ?').pluck().get(me.id, 'ana@example.com', 'Poupadora'), 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM login_tokens WHERE email = 'ana@example.com'").pluck().get(), 0);
  // the price stays in the pool, unlinked
  assert.deepStrictEqual(db.prepare('SELECT user_id, price_cents FROM purchases').all(), [{ user_id: -1, price_cents: 105 }]);
  assert.strictEqual(db.prepare('SELECT name FROM users WHERE id = -1').pluck().get(), 'Anónimo');
  // the session is gone too
  assert.strictEqual((await ctx.get('/api/me', A)).status, 401);
});

test('a second deletion reuses the anonymous placeholder; the placeholder itself cannot be deleted', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'A' }, { name: 'B' }] });
  deleteAccount(db, 1);
  deleteAccount(db, 2);
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM users WHERE name = 'Anónimo'").pluck().get(), 1);
  assert.throws(() => deleteAccount(db, -1));
});

test('someone who took a package photo can still delete their account; the photo stays, unlinked', async (t) => {
  const { deleteAccount } = require('../src/delete-account');
  const { db } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  db.prepare("INSERT INTO products (ean, photo_path, photo_by) VALUES ('8411135670198', 'x.jpg', 1)").run();
  assert.strictEqual(deleteAccount(db, 1).deleted, true);
  assert.deepStrictEqual(db.prepare("SELECT photo_path, photo_by FROM products WHERE ean = '8411135670198'").get(), { photo_path: 'x.jpg', photo_by: null });
});
