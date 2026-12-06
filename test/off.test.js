const { test } = require('node:test');
const assert = require('node:assert');
const { fetchProduct, enrichProduct, needsLookup, USER_AGENT } = require('../src/off');
const found = require('./fixtures/off/found.json');
const notFound = require('./fixtures/off/not-found.json');
const { startApp } = require('./helpers');

const reply = (status, body) => async (url, init) => {
  reply.last = { url, init };
  return { ok: status < 400, status, json: async () => body };
};

test('a found product is mapped to our fields, sending the User-Agent their policy asks for', async () => {
  const r = await fetchProduct('5000112637922', { fetchImpl: reply(200, found) });
  assert.deepStrictEqual(r, { status: 'found', fields: {
    name: 'Coca-Cola Original', brand: 'Coca-Cola', quantity: '330 ml', category: 'Refrigerantes', category_group: 'Refrigerantes',
    image_url: found.product.image_front_url, nutriscore: 'E' } });
  assert.match(reply.last.url, /\/api\/v2\/product\/5000112637922\.json\?fields=/);
  assert.match(reply.last.init.headers['user-agent'], /^PrecoJusto\/[\d.]+ \(https:\/\/github\.com\/luisdanielsilva\/PrecoJusto\)$/);
  assert.strictEqual(reply.last.init.headers['user-agent'], USER_AGENT);
});

test('not found: status 0 or HTTP 404', async () => {
  assert.deepStrictEqual(await fetchProduct('5601234567892', { fetchImpl: reply(200, notFound) }), { status: 'not_found' });
  assert.deepStrictEqual(await fetchProduct('5601234567892', { fetchImpl: reply(404, notFound) }), { status: 'not_found' });
});

test('a timeout throws, so the product stays unknown', async () => {
  // A server that never answers. The keep-alive timer stands in for the open socket a real fetch would hold.
  const hang = (url, init) => new Promise((resolve, reject) => {
    const keepAlive = setTimeout(() => {}, 5000);
    init.signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(init.signal.reason); });
  });
  await assert.rejects(fetchProduct('5000112637922', { fetchImpl: hang, timeoutMs: 50 }), /TimeoutError|aborted|timed out/i);
});

async function withProduct(t, row = {}) {
  const ctx = await startApp(t);
  ctx.db.prepare('INSERT INTO products (ean, name, name_source) VALUES (?, ?, ?)').run('5000112637922', row.name || null, row.name_source || null);
  return ctx;
}

test('enrich fills the product; a name typed by the user is never overwritten', async (t) => {
  const { db } = await withProduct(t);
  await enrichProduct(db, '5000112637922', { fetchImpl: reply(200, found) });
  let p = db.prepare('SELECT * FROM products').get();
  assert.strictEqual(p.name, 'Coca-Cola Original');
  assert.strictEqual(p.name_source, 'off');
  assert.strictEqual(p.off_status, 'found');
  assert.strictEqual(p.in_off, 1);
  assert.strictEqual(p.nutriscore, 'E');
  assert.strictEqual(p.category_group, 'Refrigerantes');

  db.prepare("UPDATE products SET name = 'Coca de casa', name_source = 'user'").run();
  await enrichProduct(db, '5000112637922', { fetchImpl: reply(200, found) });
  p = db.prepare('SELECT * FROM products').get();
  assert.strictEqual(p.name, 'Coca de casa');
  assert.strictEqual(p.name_source, 'user');
});

test('enrich: not found is recorded, errors leave it unknown', async (t) => {
  const { db } = await withProduct(t);
  const err = await enrichProduct(db, '5000112637922', { fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  assert.strictEqual(err.status, 'error');
  assert.strictEqual(db.prepare('SELECT off_status FROM products').pluck().get(), 'unknown');
  assert.strictEqual(db.prepare('SELECT in_off FROM products').pluck().get(), null, 'not checked: neither yes nor no');
  await enrichProduct(db, '5000112637922', { fetchImpl: reply(200, notFound) });
  const p = db.prepare('SELECT * FROM products').get();
  assert.strictEqual(p.off_status, 'not_found');
  assert.strictEqual(p.in_off, 0, 'the yes/no column: not in Open Food Facts');
  assert.ok(p.off_checked_at);
});

test('needsLookup: unknown always, not_found only after 30 days, found never', () => {
  const now = Date.parse('2026-12-04T00:00:00Z');
  assert.strictEqual(needsLookup({ off_status: 'unknown' }, now), true);
  assert.strictEqual(needsLookup({ off_status: 'found' }, now), false);
  assert.strictEqual(needsLookup({ off_status: 'not_found', off_checked_at: '2026-11-20T00:00:00Z' }, now), false);
  assert.strictEqual(needsLookup({ off_status: 'not_found', off_checked_at: '2026-10-01T00:00:00Z' }, now), true);
});

test('scanning a new product triggers one background lookup and the scan does not wait for it', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const lookups = [];
  ctx.events.on('product:lookup', (ean) => lookups.push(ean));
  const res = await ctx.post('/api/scan', { code: '5000112637922' }, { headers: { 'Tailscale-User-Login': 'a@x' } });
  assert.strictEqual(res.status, 201);
  assert.deepStrictEqual(lookups, ['5000112637922']);
});

test('live Open Food Facts (only with NETWORK_TESTS=1)', { skip: !process.env.NETWORK_TESTS }, async () => {
  const r = await fetchProduct('5000112637922', { timeoutMs: 15000 });
  assert.strictEqual(r.status, 'found');
  assert.ok(r.fields.name);
});

test('category group: the most specific known group wins; unknown tags give none', () => {
  const { groupOf } = require('../src/off');
  assert.strictEqual(groupOf(['en:beverages', 'en:hot-beverages', 'en:coffees', 'en:ground-coffees']), 'Café');
  assert.strictEqual(groupOf(['en:dairies', 'en:milks', 'en:semi-skimmed-milks']), 'Leite');
  assert.strictEqual(groupOf(['en:plant-based-foods', 'en:something-rare']), null);
  assert.strictEqual(groupOf(undefined), null);
});
