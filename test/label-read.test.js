const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');
const { readLabel, readPendingLabels, labelReadingOn } = require('../src/label-read');
const { markVerified } = require('../src/pool');

// A fake photo reader (the ai.js interface): records each request, answers with `output`.
function fakeClient(output) {
  const calls = [];
  const full = output && { ean: null, name: null, brand: null, quantity: null, category: null, ...output };
  return { calls, price: { input: 2, output: 6 }, readImage: async (req) => { calls.push(req); return { parsed: full, usage: { input_tokens: 1500, output_tokens: 50 }, refused: false }; } };
}

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const { db } = ctx;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.CLAUDE_MONTHLY_CAP_USD = '5';
  t.after(() => { delete process.env.ANTHROPIC_API_KEY; delete process.env.CLAUDE_MONTHLY_CAP_USD; });
  const dir = ctx.app.locals.photoDir;
  fs.mkdirSync(dir, { recursive: true });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'L', 41.55, -8.42)").run();
  db.prepare("INSERT INTO boost (city, starts, ends) VALUES ('Braga', '2026-12-01', '2026-12-31')").run();
  let n = 0;
  ctx.price = ({ ean, user = 1, cents = 129, proof = 'label_photo' }) => {
    db.prepare("INSERT INTO products (ean, name, brand) VALUES (?, 'Leite', 'Mimosa') ON CONFLICT DO NOTHING").run(ean);
    const file = `p${++n}.jpg`;
    fs.writeFileSync(path.join(dir, file), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    return db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof, photo_path)
      VALUES (?, ?, ?, 's', ?, '2026-12-04', ?, ?)`).run(`lr-${n}-xxxxxxxx`, user, ean, cents, proof, proof === 'label_photo' ? file : null).lastInsertRowid;
  };
  ctx.row = (id) => db.prepare('SELECT status, status_reason, label_read_cents, label_check FROM purchases WHERE id = ?').get(id);
  ctx.cents = (id) => db.prepare('SELECT COALESCE(SUM(cents), 0) FROM points WHERE purchase_id = ?').pluck().get(id);
  ctx.opts = { dir };
  return ctx;
}

test('reading is on only with an API key and a monthly cap', () => {
  assert.strictEqual(labelReadingOn({}), false);
  assert.strictEqual(labelReadingOn({ ANTHROPIC_API_KEY: 'k' }), false);
  assert.strictEqual(labelReadingOn({ ANTHROPIC_API_KEY: 'k', CLAUDE_MONTHLY_CAP_USD: '5' }), true);
  assert.strictEqual(labelReadingOn({ XAI_API_KEY: 'k' }), false);
  assert.strictEqual(labelReadingOn({ XAI_API_KEY: 'k', AI_MONTHLY_CAP_USD: '2' }), true);
});

test('a label read that matches the typed price verifies it and pays the boost cents', async (t) => {
  const ctx = await setup(t);
  const id = ctx.price({ ean: '1000000000001', cents: 129 });
  const client = fakeClient({ readable: true, price_cents: 129 });
  const r = await readLabel(ctx.db, id, { client, ...ctx.opts });
  assert.deepStrictEqual([r.check, r.read_cents], ['match', 129]);
  assert.deepStrictEqual(ctx.row(id), { status: 'verified', status_reason: 'label photo matches', label_read_cents: 129, label_check: 'match' });
  assert.strictEqual(ctx.cents(id), 5);
  // the request: the photo, the instructions, a schema; the spend is counted at the reader's price
  const p = client.calls[0];
  assert.deepStrictEqual([...p.jpeg], [0xff, 0xd8, 0xff, 0xd9]);
  assert.match(p.instructions, /price label/);
  assert.ok(p.schema.shape.price_cents && p.schema.shape.ean && p.schema.shape.category);
  assert.strictEqual(ctx.db.prepare('SELECT micro_usd FROM api_spend').pluck().get(), 1500 * 2 + 50 * 6);
});

test('a mismatch blocks the cents, even when a second person later confirms the price', async (t) => {
  const ctx = await setup(t);
  const id = ctx.price({ ean: '1000000000002', cents: 129 });
  const r = await readLabel(ctx.db, id, { client: fakeClient({ readable: true, price_cents: 199 }), ...ctx.opts });
  assert.strictEqual(r.check, 'mismatch');
  assert.strictEqual(ctx.row(id).status, 'pending', 'a mismatch never verifies');
  markVerified(ctx.db, id, 'confirmed by another person');
  assert.strictEqual(ctx.cents(id), 0, 'points maybe, cents never');
  assert.ok(ctx.db.prepare('SELECT COUNT(*) FROM points WHERE purchase_id = ? AND points > 0').pluck().get(id) > 0, 'the normal points still count');
});

test('an unreadable label earns no cents', async (t) => {
  const ctx = await setup(t);
  const id = ctx.price({ ean: '1000000000003' });
  const r = await readLabel(ctx.db, id, { client: fakeClient({ readable: false, price_cents: null }), ...ctx.opts });
  assert.strictEqual(r.check, 'unreadable');
  markVerified(ctx.db, id, 'confirmed by another person');
  assert.strictEqual(ctx.cents(id), 0);
});

test('a price verified before its label is read has its cents held back, then paid once the read matches', async (t) => {
  const ctx = await setup(t);
  const id = ctx.price({ ean: '1000000000004', cents: 249 });
  markVerified(ctx.db, id, 'confirmed by another person');
  assert.strictEqual(ctx.cents(id), 0, 'held back');
  await readLabel(ctx.db, id, { client: fakeClient({ readable: true, price_cents: 249 }), ...ctx.opts });
  assert.strictEqual(ctx.cents(id), 5, 'paid after the match');
  await readLabel(ctx.db, id, { client: fakeClient({ readable: true, price_cents: 249 }), ...ctx.opts });
  assert.strictEqual(ctx.cents(id), 5, 'never twice');
});

test('while reading is off, label photos are paid as before', async (t) => {
  const ctx = await setup(t);
  delete process.env.ANTHROPIC_API_KEY;
  const id = ctx.price({ ean: '1000000000005' });
  markVerified(ctx.db, id, 't');
  assert.strictEqual(ctx.cents(id), 5);
});

test('the job reads unread label photos only, and stops at the monthly cap', async (t) => {
  const ctx = await setup(t);
  const a = ctx.price({ ean: '1000000000006', cents: 100 });
  const b = ctx.price({ ean: '1000000000007', cents: 100 });
  ctx.price({ ean: '1000000000008', proof: 'typed' });
  const client = fakeClient({ readable: true, price_cents: 100 });
  const counts = await readPendingLabels(ctx.db, { client, ...ctx.opts });
  assert.deepStrictEqual(counts, { read: 2, match: 2, mismatch: 0, unreadable: 0, described: 0, skipped: 0 });
  assert.deepStrictEqual([ctx.row(a).label_check, ctx.row(b).label_check], ['match', 'match']);
  assert.deepStrictEqual(await readPendingLabels(ctx.db, { client, ...ctx.opts }), { read: 0, match: 0, mismatch: 0, unreadable: 0, described: 0, skipped: 0 }, 'nothing read twice');
  const c = ctx.price({ ean: '1000000000009' });
  const before = client.calls.length;
  const capped = await readPendingLabels(ctx.db, { client, capUsd: '0.000001', ...ctx.opts });
  assert.strictEqual(client.calls.length, before, 'no call past the cap');
  assert.strictEqual(capped.skipped, 1);
  assert.strictEqual(ctx.row(c).label_check, null);
});

test('the label describes the product: empty fields only, the typed name kept and given to the reader', async (t) => {
  const ctx = await setup(t);
  ctx.db.prepare("INSERT INTO products (ean, name, name_source) VALUES ('5601312078753', 'leite da vaca', 'user')").run();
  const id = ctx.price({ ean: '5601312078753', cents: 85 });
  const client = fakeClient({ readable: true, price_cents: 85, ean: '5601312078753', name: 'Leite UHT Meio-Gordo', brand: ' Mimosa ', quantity: '1 L', category: 'Leite' });
  const r = await readLabel(ctx.db, id, { client, ...ctx.opts });
  assert.deepStrictEqual([r.check, r.label_ean, r.described], ['match', '5601312078753', true]);
  assert.match(client.calls[0].instructions, /calls the product: "leite da vaca"/);
  const p = ctx.db.prepare('SELECT name, name_source, brand, quantity, category_group FROM products WHERE ean = ?').get('5601312078753');
  assert.deepStrictEqual(p, { name: 'leite da vaca', name_source: 'user', brand: 'Mimosa', quantity: '1 L', category_group: 'Leite' }, 'the typed name stays');
});

test('a label of another product (its barcode reads differently) never verifies and leaves this product alone; a group not on the list is dropped', async (t) => {
  const ctx = await setup(t);
  ctx.db.prepare("INSERT INTO products (ean) VALUES ('5601312078753')").run();
  const id = ctx.price({ ean: '5601312078753', cents: 85 });
  const r = await readLabel(ctx.db, id, { client: fakeClient({ readable: true, price_cents: 85, ean: '4006381333931', name: 'Lápis', brand: 'Stabilo' }), ...ctx.opts });
  assert.deepStrictEqual([r.check, r.label_ean, r.described], ['mismatch', '4006381333931', false], 'same price, other product: never verifies');
  assert.strictEqual(ctx.row(id).status, 'pending');
  assert.deepStrictEqual(ctx.db.prepare('SELECT name, brand FROM products WHERE ean = ?').get('5601312078753'), { name: null, brand: null });
  const id2 = ctx.price({ ean: '1000000000010', cents: 85 });
  await readLabel(ctx.db, id2, { client: fakeClient({ readable: true, price_cents: 85, category: 'Ferramentas' }), ...ctx.opts });
  assert.strictEqual(ctx.db.prepare("SELECT category_group FROM products WHERE ean = '1000000000010'").pluck().get(), null);
});

test('the instructions ask for the price with VAT, never the s/IVA one (cash & carry labels)', () => {
  const { instructionsFor } = require('../src/label-read');
  assert.match(instructionsFor(null), /vat_included_cents: .*s\/IVA/s);
});

test('cash & carry: the price with VAT is the one checked, not the large s/IVA one', async (t) => {
  const ctx = await setup(t);
  const id = ctx.price({ ean: '1000000000011', cents: 202 });
  const r = await readLabel(ctx.db, id, { client: fakeClient({ readable: true, price_cents: 164, vat_included_cents: 202 }), ...ctx.opts });
  assert.deepStrictEqual([r.check, r.read_cents], ['match', 202]);
});
