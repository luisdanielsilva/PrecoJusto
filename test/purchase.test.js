const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { todayLisbon } = require('../public/js/format.mjs');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const B = { headers: { 'Tailscale-User-Login': 'b@x' } };

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  await ctx.post('/api/scan', { code: '5000112637922' }, A);
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('node/1', 'Continente', 'Continente Braga', 41.55, -8.42)").run();
  return ctx;
}
let n = 0;
const body = (over = {}) => ({ client_id: `test-client-${++n}-${Date.now()}`, ean: '5000112637922', store_id: 'node/1', price: '1,05', ...over });

test('a purchase is saved with the right user, cents and today (Lisbon)', async (t) => {
  const { post } = await setup(t);
  const res = await post('/api/purchase', body(), B);
  assert.strictEqual(res.status, 201);
  const { purchase } = await res.json();
  assert.strictEqual(purchase.user_id, 2);
  assert.strictEqual(purchase.price_cents, 105);
  assert.strictEqual(purchase.day, todayLisbon());
  assert.strictEqual(purchase.store_id, 'node/1');
});

test('price_cents from the phone is accepted as is; an earlier day is allowed', async (t) => {
  const { post } = await setup(t);
  const { purchase } = await (await post('/api/purchase', body({ price: undefined, price_cents: 249, day: '2026-01-15' }), A)).json();
  assert.strictEqual(purchase.price_cents, 249);
  assert.strictEqual(purchase.day, '2026-01-15');
});

test('bad price, future or invalid day, unknown product or store → 400', async (t) => {
  const { post } = await setup(t);
  const cases = [
    [{ price: '1,055' }, 'bad_price'], [{ price: '-1' }, 'bad_price'], [{ price: undefined, price_cents: 1.5 }, 'bad_price'],
    [{ price: undefined, price_cents: 50001 }, 'bad_price'], [{ day: '2999-01-01' }, 'bad_day'], [{ day: '2026-02-30' }, 'bad_day'],
    [{ day: '03/12/2026' }, 'bad_day'], [{ ean: '5601234567892' }, 'unknown_product'], [{ store_id: 'node/999' }, 'unknown_store'],
    [{ client_id: 'x' }, 'bad_client_id'],
  ];
  for (const [over, error] of cases) {
    const res = await post('/api/purchase', body(over), A);
    assert.strictEqual(res.status, 400, JSON.stringify(over));
    assert.strictEqual((await res.json()).error, error, JSON.stringify(over));
  }
});

test('the same client_id twice saves once; another user cannot reuse it', async (t) => {
  const { db, post } = await setup(t);
  const b = body();
  assert.strictEqual((await post('/api/purchase', b, A)).status, 201);
  const again = await post('/api/purchase', b, A);
  assert.strictEqual(again.status, 200);
  assert.strictEqual((await again.json()).duplicate, true);
  assert.strictEqual((await post('/api/purchase', b, B)).status, 409);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM purchases').pluck().get(), 1);
});

test('needs a known user', async (t) => {
  const { post } = await setup(t);
  assert.strictEqual((await post('/api/purchase', body())).status, 401);
});

test('server side of offline sync: re-sending after a lost answer still gives one row', async (t) => {
  const { db, post } = await setup(t);
  const b = body();
  const first = await post('/api/purchase', b, A);
  assert.strictEqual(first.status, 201);
  // the phone never saw the answer (signal dropped) and sends again, twice
  const again = await Promise.all([post('/api/purchase', b, A), post('/api/purchase', b, A)]);
  assert.deepStrictEqual(again.map((r) => r.status), [200, 200]);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM purchases').pluck().get(), 1);
});
