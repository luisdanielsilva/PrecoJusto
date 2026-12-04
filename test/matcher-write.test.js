const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { applyMatcherOutput } = require('../src/matcher/write');
const { validateOutput } = require('../src/matcher/schema');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const EAN = '5000112637922';
const pd = (over = {}) => ({ chain: 'Pingo Doce', status: 'matched', pid: '1008369', url: 'https://www.pingodoce.pt/home/produtos/x/coca-cola-1008369.html',
  name: 'Coca-Cola Original', size: '330 ml', ean_listed: null, price_cents: 99, reason: 'same brand, variant and size', ...over });
const ct = (over = {}) => ({ chain: 'Continente', status: 'matched', pid: '2210946', url: 'https://www.continente.pt/produto/coca-cola-2210946.html',
  name: 'Coca-Cola Original 330 ml', size: '330 ml', ean_listed: EAN, price_cents: 95, reason: 'EAN match', ...over });

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await ctx.post('/api/scan', { code: EAN }, A);
  ctx.links = () => ctx.db.prepare('SELECT chain, status, pid, note, last_error FROM chain_links ORDER BY chain').all();
  ctx.prices = () => ctx.db.prepare('SELECT chain, day, price_cents, source FROM online_prices ORDER BY chain').all();
  return ctx;
}

test('a valid output updates both links and records today\'s price', async (t) => {
  const { db, links, prices } = await setup(t);
  const r = applyMatcherOutput(db, { ean: EAN, results: [pd(), ct()] }, { day: '2026-12-04' });
  assert.strictEqual(r.applied.length, 2);
  assert.deepStrictEqual(links().map((l) => [l.chain, l.status, l.pid, l.note]),
    [['Continente', 'matched', '2210946', 'EAN match'], ['Pingo Doce', 'matched', '1008369', 'same brand, variant and size']]);
  assert.deepStrictEqual(prices(), [{ chain: 'Continente', day: '2026-12-04', price_cents: 95, source: 'matcher' },
    { chain: 'Pingo Doce', day: '2026-12-04', price_cents: 99, source: 'matcher' }]);
});

test('not JSON-shaped, wrong host, missing field: nothing changes, links stay pending with the reason', async (t) => {
  const { db, links, prices } = await setup(t);
  for (const bad of [
    null, [], 'text', { ean: EAN }, { ean: EAN, results: [] },
    { ean: EAN, results: [pd({ url: 'https://evil.example/pingodoce.pt' })] },
    { ean: EAN, results: [pd({ url: 'http://www.pingodoce.pt/x' })] },
    { ean: EAN, results: [pd({ name: undefined })] },
    { ean: EAN, results: [pd({ price_cents: 0 })] },
    { ean: EAN, results: [pd({ price_cents: 1.5 })] },
    { ean: EAN, results: [pd({ chain: 'Lidl' })] },
    { ean: EAN, results: [pd({ status: 'maybe' })] },
  ]) {
    const r = applyMatcherOutput(db, bad);
    assert.strictEqual(r.applied.length, 0, JSON.stringify(bad));
  }
  assert.ok(links().every((l) => l.status === 'pending'));
  assert.match(links()[1].last_error, /invalid matcher output/);
  assert.deepStrictEqual(prices(), []);
});

test('Continente: a listed EAN different from ours (or missing) is rejected', async (t) => {
  const { db, links } = await setup(t);
  let r = applyMatcherOutput(db, { ean: EAN, results: [ct({ ean_listed: '5000112637939' })] });
  assert.strictEqual(r.applied.length, 0);
  assert.match(r.rejected[0].error, /listed EAN 5000112637939 is not/);
  r = applyMatcherOutput(db, { ean: EAN, results: [ct({ ean_listed: null })] });
  assert.match(r.rejected[0].error, /listed EAN missing/);
  assert.strictEqual(links()[0].status, 'pending');
  // the same EAN with leading zeros (EAN-14 / GTIN) is the same product
  r = applyMatcherOutput(db, { ean: EAN, results: [ct({ ean_listed: `0${EAN}` })] });
  assert.strictEqual(r.applied.length, 1);
});

test('not_found is recorded with its reason; one bad result does not block the good one', async (t) => {
  const { db, links } = await setup(t);
  const r = applyMatcherOutput(db, { ean: EAN, results: [{ chain: 'Continente', status: 'not_found', reason: 'no product with this EAN' }, pd()] });
  assert.strictEqual(r.applied.length, 2);
  assert.deepStrictEqual(links().map((l) => [l.chain, l.status]), [['Continente', 'not_found'], ['Pingo Doce', 'matched']]);
});

test('schema: a well-formed output passes', () => {
  assert.strictEqual(validateOutput({ ean: EAN, results: [pd(), ct()] }).ok, true);
});

test('Pingo Doce: a different size or a multipack for a single item is rejected', async (t) => {
  const { db, links } = await setup(t);
  db.prepare("UPDATE products SET name = 'Coca-Cola Original', quantity = '330 ml' WHERE ean = ?").run(EAN);
  let r = applyMatcherOutput(db, { ean: EAN, results: [pd({ size: '1,5 L' })] });
  assert.match(r.rejected[0].error, /size differs/);
  r = applyMatcherOutput(db, { ean: EAN, results: [pd({ size: '6 x 330 ml', name: 'Coca-Cola pack 6' })] });
  assert.match(r.rejected[0].error, /size differs|multipack/);
  r = applyMatcherOutput(db, { ean: EAN, results: [pd({ size: null, name: 'Coca-Cola Original pack 6' })] });
  assert.match(r.rejected[0].error, /multipack mismatch/);
  assert.strictEqual(links()[1].status, 'pending');
  r = applyMatcherOutput(db, { ean: EAN, results: [pd({ size: '0,33 L' })] });
  assert.strictEqual(r.applied.length, 1, 'same size written differently is accepted');
});
