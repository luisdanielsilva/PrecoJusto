const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('views are counted for the owners of the prices shown, never for the viewer, and no viewer is stored', async (t) => {
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }, { name: 'Eva', login: 'e@x' }] });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('l', 'Lidl', 'L', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  const day = new Date().toISOString().slice(0, 10);
  db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES ('im-1-xxxxxxxx', 1, '5000112637922', 'l', 100, ?, 'verified'), ('im-2-xxxxxxxx', 2, '5000112637922', 'l', 100, ?, 'verified')").run(day, day);
  const as = (l) => ({ headers: { 'Tailscale-User-Login': l } });
  await get('/api/product/5000112637922/community', as('e@x'));
  await get('/api/product/5000112637922/community', as('e@x'));
  await get('/api/product/5000112637922/community', as('a@x')); // Ana looking at her own price: not a view for her
  const p = async (l) => (await (await get('/api/profile', as(l))).json()).views_this_month;
  assert.deepStrictEqual([await p('a@x'), await p('b@x'), await p('e@x')], [2, 3, 0]);
  assert.deepStrictEqual(db.prepare('PRAGMA table_info(impact)').all().map((c) => c.name), ['user_id', 'month', 'views'], 'no viewer column');
});
