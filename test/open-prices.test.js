// Open Prices by barcode, shown as "Preço online" (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { openPrices, _cache } = require('../src/open-prices');

const item = (price, date, name, brand, city, cc, extra = {}) => ({ price, currency: 'EUR', date, price_is_discounted: false, owner: 'someone',
  location: { osm_name: name, osm_brand: brand, osm_address_city: city, osm_address_country_code: cc }, ...extra });
const body = { items: [
  item(1.19, '2026-11-28', 'Continente Modelo Avintes', 'Continente', 'Avintes', 'PT'),
  item(1.29, '2026-10-01', 'Continente Modelo Avintes', 'Continente', 'Avintes', 'PT'),   // older at the same shop
  item(0.99, '2026-12-01', 'Carrefour City', 'Carrefour City', 'Nancy', 'FR'),
  item(1.09, '2026-11-20', 'Pingo Doce Tercena', 'Pingo Doce', 'Tercena', 'PT', { price_is_discounted: true }),
  item(2, '2026-11-20', 'X', 'X', 'Y', 'GB', { currency: 'GBP' }),
] };
const fake = (calls = []) => async (url) => { calls.push(url); return { ok: true, json: async () => body }; };

test('latest price per shop, Portuguese shops first, chains recognised, no contributor names', async () => {
  _cache.clear();
  const calls = [];
  const r = await openPrices('5601312002888', { fetchImpl: fake(calls) });
  assert.match(calls[0], /product_code=5601312002888/);
  assert.deepStrictEqual(r.items.map((i) => [i.chain, i.price_cents, i.day, i.country, i.promo]), [
    ['Continente', 119, '2026-11-28', 'PT', false],
    ['Pingo Doce', 109, '2026-11-20', 'PT', true],
    ['other', 99, '2026-12-01', 'FR', false],
  ]);
  assert.ok(!JSON.stringify(r).includes('someone'));
  await openPrices('5601312002888', { fetchImpl: fake(calls) });
  assert.strictEqual(calls.length, 1, 'cached');
});

test('the product endpoint: bad codes refused, Open Prices down → 502 in Portuguese', async (t) => {
  _cache.clear();
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  ctx.app.locals.openPricesFetch = fake();
  const ok = await (await ctx.get('/api/product/5601312002888/open-prices', A)).json();
  assert.strictEqual(ok.items[0].chain, 'Continente');
  assert.strictEqual((await ctx.get('/api/product/123/open-prices', A)).status, 400);
  ctx.db.prepare('DELETE FROM open_prices_cache').run();
  ctx.app.locals.openPricesFetch = async () => ({ ok: false, status: 503 });
  const down = await ctx.get('/api/product/5601312002888/open-prices', A);
  assert.strictEqual(down.status, 502);
  assert.match((await down.json()).message, /Open Prices/);
});

test('a scan starts the search in the background; the product page reads the stored answer', async (t) => {
  _cache.clear();
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const calls = [];
  ctx.app.locals.openPricesFetch = fake(calls);
  await ctx.post('/api/scan', { code: '5601312002888' }, { headers: { 'Tailscale-User-Login': 'a@x' } });
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(ctx.db.prepare('SELECT COUNT(*) FROM open_prices_cache').pluck().get(), 1);
  const r = await (await ctx.get('/api/product/5601312002888/open-prices', { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.strictEqual(r.items[0].price_cents, 119);
  assert.strictEqual(calls.length, 1, 'read from the database, not searched again');
});

test('Open Prices is only the fallback: shown when there is no other price for the product', async () => {
  const { needsFallback } = await import('../public/js/price-sources.mjs');
  assert.strictEqual(needsFallback({}), true);
  assert.strictEqual(needsFallback({ purchases: [], links: [{ status: 'pending' }], community: { chains: [] } }), true);
  assert.strictEqual(needsFallback({ community: { teaser: { prices: 0 } } }), true);
  assert.strictEqual(needsFallback({ purchases: [{ price_cents: 100 }] }), false, 'a price of yours');
  assert.strictEqual(needsFallback({ links: [{ status: 'matched', latest: { price_cents: 99 } }] }), false, 'a chain price');
  assert.strictEqual(needsFallback({ community: { chains: [{ chain: 'Continente' }] } }), false, 'verified community prices');
  assert.strictEqual(needsFallback({ community: { teaser: { prices: 3 } } }), false, 'community prices you cannot see yet');
});

test('a scan of a product that already has a price does not search Open Prices', async (t) => {
  _cache.clear();
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const calls = [];
  ctx.app.locals.openPricesFetch = fake(calls);
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  await ctx.post('/api/scan', { code: '5601312002888' }, A);
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('l', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  const uid = ctx.db.prepare('SELECT id FROM users LIMIT 1').pluck().get();
  ctx.db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES ('op-1-xxxxxxxx', ?, '5601312002888', 'l', 99, ?)").run(uid, new Date().toISOString().slice(0, 10));
  await new Promise((r) => setTimeout(r, 50));
  calls.length = 0;
  _cache.clear();
  await ctx.post('/api/scan', { code: '5601312002888' }, A);
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(calls.length, 0);
});
