// A shelf-label photo instead of a barcode scan: the agent reads the barcode and the price (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
// A fake photo reader (the ai.js interface): records each request, answers with `output`.
const fake = (output) => ({ calls: 0, price: { input: 2, output: 6 }, readImage: async function readImage() { this.calls += 1; return { parsed: { ean: null, price_cents: null, name: null, brand: null, quantity: null, category: null, ...output }, usage: { input_tokens: 1000, output_tokens: 100 }, refused: false }; } });
const post = (ctx, body = JPEG) => fetch(`${ctx.base}/api/label/read`, { method: 'POST', headers: { 'Tailscale-User-Login': 'a@x', 'content-type': 'image/jpeg' }, body });

test('reader off (no key): says so, reads nothing', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const r = await (await post(ctx)).json();
  assert.deepStrictEqual(r, { ok: false, reader: 'off' });
  assert.strictEqual((await post(ctx, Buffer.from('nope'))).status, 400);
});

test('reader on: barcode (check digit verified) and price; a misread barcode is dropped', async (t) => {
  process.env.CLAUDE_MONTHLY_CAP_USD = '5';
  t.after(() => { delete process.env.CLAUDE_MONTHLY_CAP_USD; });
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  ctx.app.locals.receiptClient = fake({ readable: true, ean: '5601312078753', price_cents: 85 });
  assert.deepStrictEqual(await (await post(ctx)).json(), { ok: true, reader: 'on', ean: '5601312078753', price_cents: 85, name: null, brand: null, quantity: null, category: null });
  ctx.app.locals.receiptClient = fake({ readable: true, ean: '5601312078754', price_cents: 85 });
  assert.deepStrictEqual(await (await post(ctx)).json(), { ok: true, reader: 'on', ean: null, price_cents: 85, name: null, brand: null, quantity: null, category: null }, 'bad check digit');
  assert.ok(ctx.db.prepare('SELECT COUNT(*) FROM api_spend').pluck().get() >= 1, 'the spend counts against the monthly cap');
});

test('the name and size printed on the label complete a new product; they never replace what is known', async (t) => {
  process.env.CLAUDE_MONTHLY_CAP_USD = '5';
  t.after(() => { delete process.env.CLAUDE_MONTHLY_CAP_USD; });
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  ctx.app.locals.receiptClient = fake({ readable: true, ean: '5601312078753', price_cents: 85, name: '  Leite  Meio Gordo ', brand: 'Mimosa', quantity: '1 L', category: 'Leite' });
  const r = await (await post(ctx)).json();
  assert.deepStrictEqual([r.name, r.brand, r.quantity, r.category], ['Leite Meio Gordo', 'Mimosa', '1 L', 'Leite']);
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  const s = await (await ctx.post('/api/scan', { code: r.ean, label: { name: r.name, brand: r.brand, quantity: r.quantity, category: r.category } }, A)).json();
  assert.deepStrictEqual([s.product.name, s.product.brand, s.product.quantity], ['Leite Meio Gordo', 'Mimosa', '1 L']);
  assert.strictEqual(ctx.db.prepare('SELECT category_group FROM products WHERE ean = ?').pluck().get(r.ean), 'Leite');
  const p = ctx.db.prepare('SELECT name_source FROM products WHERE ean = ?').get(r.ean);
  assert.strictEqual(p.name_source, null, 'Open Food Facts may still give a better name');
  await ctx.post('/api/scan', { code: r.ean, label: { name: 'Outro nome', quantity: '2 L' } }, A);
  const q = ctx.db.prepare('SELECT name, quantity FROM products WHERE ean = ?').get(r.ean);
  assert.deepStrictEqual([q.name, q.quantity], ['Leite Meio Gordo', '1 L']);
});
