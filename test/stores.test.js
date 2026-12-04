const { test } = require('node:test');
const assert = require('node:assert');
const sample = require('./fixtures/overpass-braga-sample.json');
const { chainFor, parseOverpass, upsertStores, fetchOverpass } = require('../src/stores');
const { startApp } = require('./helpers');

test('brand and name tags map to the fixed chain list', () => {
  assert.strictEqual(chainFor({ brand: 'Continente Modelo' }), 'Continente');
  assert.strictEqual(chainFor({ brand: 'Continente Bom Dia' }), 'Continente');
  assert.strictEqual(chainFor({ name: 'Pingo Doce & Go' }), 'Pingo Doce');
  assert.strictEqual(chainFor({ brand: 'My Auchan' }), 'Auchan');
  assert.strictEqual(chainFor({ brand: 'Intermarché Super' }), 'Intermarché');
  assert.strictEqual(chainFor({ brand: 'Minipreço' }), 'Minipreço');
  assert.strictEqual(chainFor({ name: 'Mercado Central' }), 'other');
  assert.strictEqual(chainFor({ brand: 'BP' }), null);
  assert.strictEqual(chainFor({ brand: 'Freitas;Galp' }), null);
  assert.strictEqual(chainFor({ brand: 'Darty', name: 'Darty' }), null);
});

test('the real Overpass sample becomes store rows, skipping fuel and electronics', () => {
  const rows = parseOverpass(sample);
  const chains = rows.map((r) => r.chain);
  for (const c of ['Continente', 'Pingo Doce', 'Lidl', 'Mercadona', 'Aldi', 'Auchan', 'Intermarché', 'Minipreço']) assert.ok(chains.includes(c), c);
  assert.ok(!rows.some((r) => /BP|Darty/.test(r.name)));
  for (const r of rows) {
    assert.match(r.id, /^(node|way|relation)\/\d+$/);
    assert.ok(r.lat > 41 && r.lat < 42 && r.lon > -9 && r.lon < -8, r.id);
  }
  assert.ok(rows.some((r) => r.name === 'Supermercado (sem nome)'));
});

test('loading twice does not duplicate, and a store missing later is kept', async (t) => {
  const { db } = await startApp(t);
  const rows = parseOverpass(sample);
  assert.strictEqual(upsertStores(db, rows).added, rows.length);
  assert.strictEqual(upsertStores(db, rows).added, 0);
  upsertStores(db, rows.slice(1));
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM stores').pluck().get(), rows.length);
});

test('when every server fails, fetchOverpass throws and nothing is written', async () => {
  const failing = async () => ({ ok: false, status: 504, text: async () => '<html>504 Gateway Time-out</html>' });
  await assert.rejects(fetchOverpass({ servers: ['a', 'b'], fetchImpl: failing }), /all Overpass servers failed/);
});

test('fetchOverpass falls back to the next server', async () => {
  let calls = 0;
  const flaky = async () => (++calls === 1
    ? { ok: false, status: 502, text: async () => '# 502 Gateway Timeout' }
    : { ok: true, status: 200, text: async () => JSON.stringify(sample) });
  const json = await fetchOverpass({ servers: ['a', 'b'], fetchImpl: flaky });
  assert.strictEqual(json.elements.length, sample.elements.length);
});

test('GET /api/stores lists stores by chain, "other" last, with attribution', async (t) => {
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  upsertStores(db, parseOverpass(sample));
  const body = await (await get('/api/stores', { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.match(body.attribution, /OpenStreetMap/);
  const chains = body.stores.map((s) => s.chain);
  assert.strictEqual(chains.at(-1), 'other');
  assert.deepStrictEqual(chains.filter((c) => c !== 'other'), [...chains.filter((c) => c !== 'other')].sort());
});
