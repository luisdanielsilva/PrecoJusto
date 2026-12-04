const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const B = { headers: { 'Tailscale-User-Login': 'b@x' } };
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana Pessoa', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c', 'Continente', 'Continente Braga', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean, name) VALUES ('5000112637922', 'Azeite'), ('96385074', 'Leite')").run();
  ctx.deal = async (ean, ends) => (await (await ctx.post('/api/deals', { ean, store_id: 'c', price_cents: 500, ends }, A)).json()).deal.id;
  return ctx;
}

test('one vote per person (changeable); the list sorts by score', async (t) => {
  const { post, get, deal } = await setup(t);
  const a = await deal('5000112637922', inDays(3));
  const b = await deal('96385074', inDays(3));
  await post(`/api/deals/${b}/vote`, { value: 1 }, A);
  assert.deepStrictEqual(await (await post(`/api/deals/${b}/vote`, { value: 1 }, B)).json(), { score: 2 });
  assert.deepStrictEqual(await (await post(`/api/deals/${b}/vote`, { value: 1 }, B)).json(), { score: 2 }, 'voting twice counts once');
  assert.deepStrictEqual(await (await post(`/api/deals/${b}/vote`, { value: -1 }, B)).json(), { score: 0 }, 'changed');
  await post(`/api/deals/${a}/vote`, { value: 1 }, B);
  const { deals } = await (await get('/api/deals', A)).json();
  assert.deepStrictEqual(deals.map((d) => [d.product, d.score]), [['Azeite', 1], ['Leite', 0]]);
  assert.strictEqual((await post(`/api/deals/${a}/vote`, { value: 5 }, A)).status, 400);
});

test('expired deals disappear and cannot be voted on; public headlines show no person', async (t) => {
  const { db, post, get, deal } = await setup(t);
  const a = await deal('5000112637922', inDays(2));
  db.prepare("UPDATE deals SET ends = '2020-01-01' WHERE id = ?").run(a);
  assert.strictEqual((await post(`/api/deals/${a}/vote`, { value: 1 }, A)).status, 404);
  assert.deepStrictEqual((await (await get('/api/deals', A)).json()).deals, []);
  await deal('96385074', inDays(2));
  const res = await get('/api/deals/headlines');
  assert.strictEqual(res.status, 200, 'public: no login');
  const text = await res.text();
  assert.deepStrictEqual(JSON.parse(text).deals.map((d) => [d.product, d.chain, d.price_cents]), [['Leite', 'Continente', 500]]);
  assert.doesNotMatch(text, /Ana|Pessoa|user|store_id/);
});
