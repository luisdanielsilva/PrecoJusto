const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const B = { headers: { 'Tailscale-User-Login': 'b@x' } };

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('node/1', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean, name) VALUES ('5000112637922', 'Coca-Cola')").run();
  let n = 0;
  ctx.buy = async (who, day, price) => (await (await ctx.post('/api/purchase', { client_id: `rc-${++n}-xxxxxxxx`, ean: '5000112637922', store_id: 'node/1', price_cents: price, day }, who)).json()).purchase;
  ctx.del = (id, who) => ctx.call('DELETE', `/api/purchase/${id}`, who);
  return ctx;
}

test('recent: both users, newest day first, with product, store and who', async (t) => {
  const { buy, get } = await setup(t);
  await buy(A, '2026-12-01', 100);
  await buy(B, '2026-12-03', 120);
  await buy(A, '2026-12-02', 110);
  const { purchases, me } = await (await get('/api/recent', A)).json();
  assert.strictEqual(me, 1);
  assert.deepStrictEqual(purchases.map((p) => [p.day, p.user_name, p.price_cents]), [['2026-12-03', 'Rui', 120], ['2026-12-02', 'Ana', 110], ['2026-12-01', 'Ana', 100]]);
  assert.strictEqual(purchases[0].product_name, 'Coca-Cola');
  assert.strictEqual(purchases[0].store_name, 'Lidl');
});

test('recent: at most 50', async (t) => {
  const { buy, get } = await setup(t);
  for (let i = 0; i < 55; i++) await buy(A, '2026-12-01', 100 + i);
  assert.strictEqual((await (await get('/api/recent', A)).json()).purchases.length, 50);
});

test('you can delete your own purchase; it disappears but stays in the database', async (t) => {
  const { buy, del, get, db } = await setup(t);
  const p = await buy(A, '2026-12-01', 100);
  assert.strictEqual((await del(p.id, A)).status, 200);
  assert.strictEqual((await (await get('/api/recent', A)).json()).purchases.length, 0);
  assert.ok(db.prepare('SELECT deleted_at FROM purchases WHERE id = ?').pluck().get(p.id));
  assert.strictEqual((await del(p.id, A)).status, 404, 'already deleted');
});

test("you cannot delete the other person's purchase", async (t) => {
  const { buy, del, get } = await setup(t);
  const p = await buy(B, '2026-12-01', 100);
  assert.strictEqual((await del(p.id, A)).status, 403);
  assert.strictEqual((await (await get('/api/recent', A)).json()).purchases.length, 1);
  assert.strictEqual((await del(999, A)).status, 404);
  assert.strictEqual((await del(p.id, {})).status, 401);
});

test('public site: the purchases list holds only your own (never who else bought what, where, when)', async (t) => {
  const { createLoginToken } = require('../src/auth');
  const ctx = await startApp(t, { publicMode: true });
  const login = async (email) => {
    const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${createLoginToken(ctx.db, email)}`, redirect: 'manual' });
    return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
  };
  const ana = await login('ana@example.com');
  await login('rui@example.com');
  const id = (email) => ctx.db.prepare('SELECT id FROM users WHERE email = ?').pluck().get(email);
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('l', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  const buy = (user, c) => ctx.db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, ?, '5000112637922', 'l', 99, '2026-12-01')").run(c, user);
  buy(id('ana@example.com'), 'pa-1-xxxxxxxx');
  buy(id('rui@example.com'), 'pr-1-xxxxxxxx');
  const { purchases } = await (await ctx.get('/api/recent', ana)).json();
  assert.deepStrictEqual(purchases.map((p) => p.user_id), [id('ana@example.com')]);
});
