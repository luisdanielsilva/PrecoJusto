const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { startApp } = require('./helpers');
const { scrub } = require('../src/receipts');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const parsed = {
  chain: 'Continente', store_name: 'Continente Braga NIF 500100144', date: '2026-12-03', total_cents: 437,
  lines: [
    { text: 'LEITE MG MIMOSA 1L', quantity: 2, price_cents: 178 },
    { text: 'PAO FORMA', quantity: null, price_cents: 129 },
    { text: 'AZEITE GALLO 75CL', quantity: null, price_cents: 130 },
    { text: 'CARTAO **** 4321 VISA', quantity: null, price_cents: 437 },
    { text: 'CONTRIBUINTE 123456789', quantity: null, price_cents: 0 },
  ],
};
// A fake photo reader (the ai.js interface): records each request, answers with `output`.
function fakeClient(output = parsed, extra = {}) {
  const calls = [];
  return { calls, price: { input: 2, output: 6 }, readImage: async (p) => { calls.push({ ...p, jpeg: Buffer.from(p.jpeg) }); return { parsed: output, usage: { input_tokens: 3000, output_tokens: 500 }, refused: false, ...extra }; } };
}
const photo = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake receipt image'), Buffer.from([0xff, 0xd9])]);

test('scrub removes NIF, card numbers and masked cards', () => {
  assert.strictEqual(scrub('Continente Braga NIF 500100144'), 'Continente Braga');
  assert.strictEqual(scrub('CARTAO **** 4321 VISA'), '');
  assert.strictEqual(scrub('PAGO 4111 1111 1111 1111'), 'PAGO');
  assert.strictEqual(scrub('cliente 123456789'), 'cliente');
  assert.strictEqual(scrub('LEITE MG MIMOSA 1L'), 'LEITE MG MIMOSA 1L');
});

test('a receipt photo becomes store, date and lines; nothing personal is stored; the photo never reaches the disk', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  process.env.CLAUDE_MONTHLY_CAP_USD = '5';
  t.after(() => { delete process.env.CLAUDE_MONTHLY_CAP_USD; });
  const client = fakeClient();
  ctx.app.locals.receiptClient = client;
  const before = fs.readdirSync(os.tmpdir()).length;
  const res = await fetch(`${ctx.base}/api/receipt`, { method: 'POST', headers: { 'content-type': 'image/jpeg', ...A.headers }, body: photo() });
  assert.strictEqual(res.status, 201);
  const { receipt_id: id } = await res.json();
  const body = await (await ctx.get(`/api/receipt/${id}`, A)).json();
  assert.deepStrictEqual([body.receipt.chain, body.receipt.store_name, body.receipt.day, body.receipt.total_cents], ['Continente', 'Continente Braga', '2026-12-03', 437]);
  assert.deepStrictEqual(body.lines.map((l) => l.text), ['LEITE MG MIMOSA 1L', 'PAO FORMA', 'AZEITE GALLO 75CL']);
  const everything = JSON.stringify(ctx.db.prepare('SELECT * FROM receipts').all()) + JSON.stringify(ctx.db.prepare('SELECT * FROM receipt_lines').all());
  assert.doesNotMatch(everything, /500100144|123456789|4321/);
  // the request: the image, the instructions, the receipt schema
  const p = client.calls[0];
  assert.strictEqual(p.jpeg[0], 0xff);
  assert.match(p.instructions, /receipt/);
  assert.ok(p.schema.shape.lines);
  assert.ok(!fs.existsSync(ctx.app.locals.photoDir) || fs.readdirSync(ctx.app.locals.photoDir).length === 0, 'no photo stored');
  assert.ok(fs.readdirSync(os.tmpdir()).length <= before + 1, 'no temp file left behind');
});

test('not configured, over the cap, a refusal, or not a JPEG → nothing stored', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  ctx.app.locals.receiptClient = fakeClient(null, { refused: true });
  const send = (body) => fetch(`${ctx.base}/api/receipt`, { method: 'POST', headers: { 'content-type': 'image/jpeg', ...A.headers }, body });
  assert.strictEqual((await send(photo())).status, 422, 'not configured');
  process.env.CLAUDE_MONTHLY_CAP_USD = '5';
  t.after(() => { delete process.env.CLAUDE_MONTHLY_CAP_USD; });
  assert.strictEqual((await send(photo())).status, 422, 'refusal');
  assert.strictEqual((await send(Buffer.from('text'))).status, 400);
  ctx.db.prepare("INSERT OR REPLACE INTO api_spend (month, micro_usd, calls) VALUES (strftime('%Y-%m','now'), 9000000, 1)").run();
  assert.match((await (await send(photo())).json()).message, /Limite mensal/);
  assert.strictEqual(ctx.db.prepare('SELECT COUNT(*) FROM receipts').pluck().get(), 0);
});
