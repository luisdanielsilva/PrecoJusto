// A shelf-label photo instead of a barcode scan: the agent reads the barcode and the price (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const fake = (output) => ({ calls: 0, messages: { parse: async function parse() { this.calls = (this.calls || 0) + 1; return { parsed_output: output, usage: { input_tokens: 1000, output_tokens: 100 }, stop_reason: 'end_turn' }; } } });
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
  assert.deepStrictEqual(await (await post(ctx)).json(), { ok: true, reader: 'on', ean: '5601312078753', price_cents: 85 });
  ctx.app.locals.receiptClient = fake({ readable: true, ean: '5601312078754', price_cents: 85 });
  assert.deepStrictEqual(await (await post(ctx)).json(), { ok: true, reader: 'on', ean: null, price_cents: 85 }, 'bad check digit');
  assert.ok(ctx.db.prepare('SELECT COUNT(*) FROM api_spend').pluck().get() >= 1, 'the spend counts against the monthly cap');
});
