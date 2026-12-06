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

test('default store: the last store this user saved at within 3 hours, never the other user\'s', async (t) => {
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  upsertStores(db, parseOverpass(sample));
  const [s1, s2, s3] = db.prepare('SELECT id FROM stores ORDER BY id LIMIT 3').pluck().all();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  const add = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, created_at)
    VALUES (?, ?, '5000112637922', ?, 100, '2026-12-04', ?)`);
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
  add.run('c-1', 1, s1, ago(600));
  add.run('c-2', 1, s2, ago(60));
  add.run('c-3', 2, s3, ago(5));
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  const B = { headers: { 'Tailscale-User-Login': 'b@x' } };
  const a = await (await get('/api/stores', A)).json();
  assert.strictEqual(a.default_store_id, s2);
  assert.deepStrictEqual(a.recent, [s2, s1]);
  const bb = await (await get('/api/stores', B)).json();
  assert.strictEqual(bb.default_store_id, s3);
  assert.deepStrictEqual(bb.recent, [s3]);
  db.prepare("UPDATE purchases SET created_at = ? WHERE client_id = 'c-2'").run(ago(200));
  assert.strictEqual((await (await get('/api/stores', A)).json()).default_store_id, null, 'older than 3 hours: no default');
});

test('closed rule: missing from 3 refreshes in a row → closed and hidden; back again → open', async (t) => {
  const { markMissing } = require('../src/stores');
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const rows = parseOverpass(sample);
  upsertStores(db, rows);
  const gone = rows[0].id;
  const others = rows.slice(1).map((r) => r.id);
  markMissing(db, others);
  markMissing(db, others);
  const listed = async () => (await (await get('/api/stores', { headers: { 'Tailscale-User-Login': 'a@x' } })).json()).stores.map((s) => s.id);
  assert.ok((await listed()).includes(gone), 'still listed after 2 misses');
  assert.strictEqual(markMissing(db, others).closed, 1);
  assert.ok(!(await listed()).includes(gone), 'hidden after 3');
  markMissing(db, rows.map((r) => r.id));
  assert.ok((await listed()).includes(gone), 'open again when it comes back');
});

test('an Overpass error page (status 200, HTML) reports the error line, not the page header', async () => {
  const page = '<?xml version="1.0"?><html><body><p>The data is from OSM.</p>\n<p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file   or directory </p></body></html>';
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => page });
  await assert.rejects(fetchOverpass({ servers: ['a'], fetchImpl }), /a: HTTP 200: runtime error: open64: 2 No such file or directory\n?/);
});

test('Recheio and Makro (food cash & carries) are stores; other wholesalers are not', () => {
  assert.strictEqual(chainFor({ brand: 'Recheio', name: 'Recheio' }), 'Recheio');
  assert.strictEqual(chainFor({ brand: 'Makro' }), 'Makro');
  const rows = parseOverpass({ elements: [
    { type: 'way', id: 766642511, center: { lat: 41.56, lon: -8.40 }, tags: { shop: 'wholesale', brand: 'Recheio', name: 'Recheio', 'addr:city': 'Braga' } },
    { type: 'way', id: 1, center: { lat: 41.56, lon: -8.40 }, tags: { shop: 'wholesale', name: 'Armazém de Tintas' } },
  ] });
  assert.deepStrictEqual(rows.map((r) => [r.id, r.chain]), [['way/766642511', 'Recheio']]);
});
