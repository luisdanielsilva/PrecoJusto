const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');
const { stripJpegMetadata } = require('../src/photos');

// A tiny JPEG: SOI, APP0 (JFIF), APP1 (Exif with a GPS-looking string), COM, DQT stand-in, SOS + data, EOI.
function seg(marker, payload) { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(payload.length + 2, 2); return Buffer.concat([b, payload]); }
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'binary')),
  seg(0xe1, Buffer.from('Exif\0\0GPSLatitude=41.5503 Make=iPhone', 'binary')),
  seg(0xfe, Buffer.from('comment: taken at home')),
  seg(0xdb, Buffer.alloc(65, 1)),
  Buffer.from([0xff, 0xda, 0, 8, 1, 2, 3, 4, 5, 6]), Buffer.from('IMAGEDATA'), Buffer.from([0xff, 0xd9]),
]);

test('metadata (EXIF/GPS, comments) is stripped; image segments and data are kept', () => {
  const clean = stripJpegMetadata(jpeg);
  assert.ok(clean);
  assert.doesNotMatch(clean.toString('binary'), /GPSLatitude|iPhone|taken at home/);
  assert.match(clean.toString('binary'), /JFIF/);
  assert.match(clean.toString('binary'), /IMAGEDATA/);
  assert.strictEqual(stripJpegMetadata(Buffer.from('not a jpeg')), null);
  assert.strictEqual(stripJpegMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x01])), null);
});

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  ctx.A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  ctx.B = { headers: { 'Tailscale-User-Login': 'b@x' } };
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  await ctx.post('/api/scan', { code: '5000112637922' }, ctx.A);
  ctx.purchase = (await (await ctx.post('/api/purchase', { client_id: 'ph-1-xxxxxxxx', ean: '5000112637922', store_id: 's', price_cents: 100 }, ctx.A)).json()).purchase;
  ctx.upload = (body, type, who) => fetch(`${ctx.base}/api/purchase/${ctx.purchase.id}/photo`, { method: 'POST', headers: { 'content-type': type, ...who.headers }, body });
  return ctx;
}

test('upload: the photo is stored without metadata, outside the web root, proof becomes label_photo, deleted after 60 days if never verified', async (t) => {
  const ctx = await setup(t);
  const r = await ctx.upload(jpeg, 'image/jpeg', ctx.A);
  assert.strictEqual(r.status, 201);
  const row = ctx.db.prepare('SELECT proof, photo_path, photo_delete_after, created_at FROM purchases').get();
  assert.strictEqual(row.proof, 'label_photo');
  const days = (Date.parse(row.photo_delete_after) - Date.parse(row.created_at)) / 86400000;
  assert.ok(days > 59.9 && days < 60.1, `${days} days`);
  const file = path.join(ctx.app.locals.photoDir, row.photo_path);
  assert.doesNotMatch(fs.readFileSync(file).toString('binary'), /GPSLatitude/);
  assert.strictEqual((await fetch(`${ctx.base}/photos/${row.photo_path}`)).status, 404, 'not reachable by a direct URL');
  assert.strictEqual((await fetch(`${ctx.base}/data/photos/${row.photo_path}`)).status, 404);
  const own = await ctx.call('GET', `/api/purchase/${ctx.purchase.id}/photo`, ctx.A);
  assert.strictEqual(own.status, 200);
  assert.strictEqual((await ctx.call('GET', `/api/purchase/${ctx.purchase.id}/photo`, ctx.B)).status, 403);
});

test('a non-image, a PNG pretending, or someone else uploading are refused', async (t) => {
  const ctx = await setup(t);
  assert.strictEqual((await ctx.upload(Buffer.from('hello'), 'image/jpeg', ctx.A)).status, 400);
  assert.strictEqual((await ctx.upload(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/jpeg', ctx.A)).status, 400);
  assert.strictEqual((await ctx.upload(jpeg, 'image/jpeg', ctx.B)).status, 403);
  assert.strictEqual(ctx.db.prepare('SELECT proof FROM purchases').pluck().get(), 'typed');
});

test('one AI read per label: the "Fotografar etiqueta" read checks the price when the same photo is uploaded; another person or another photo is not matched', async (t) => {
  process.env.AI_MONTHLY_CAP_USD = '2';
  t.after(() => { delete process.env.AI_MONTHLY_CAP_USD; });
  const ctx = await setup(t);
  let calls = 0;
  ctx.app.locals.receiptClient = { price: { input: 1.25, output: 2.5 }, readImage: async () => { calls++; return { parsed: { readable: true, ean: '5000112637922', price_cents: 100, name: null, brand: 'Coca-Cola', quantity: '33 cl', category: 'Refrigerantes' }, usage: { input_tokens: 2000, output_tokens: 300 }, refused: false }; } };
  const read = (who) => fetch(`${ctx.base}/api/label/read`, { method: 'POST', headers: { 'content-type': 'image/jpeg', ...who.headers }, body: jpeg });
  assert.strictEqual((await (await read(ctx.A)).json()).price_cents, 100);
  assert.strictEqual(calls, 1);
  assert.strictEqual((await ctx.upload(jpeg, 'image/jpeg', ctx.A)).status, 201);
  const row = ctx.db.prepare('SELECT label_read_cents, label_check, status FROM purchases WHERE id = ?').get(ctx.purchase.id);
  assert.deepStrictEqual(row, { label_read_cents: 100, label_check: 'match', status: 'verified' }, 'checked at upload, no second read');
  assert.strictEqual(calls, 1);
  assert.strictEqual(ctx.db.prepare('SELECT brand FROM products WHERE ean = ?').pluck().get('5000112637922'), 'Coca-Cola');
  assert.strictEqual(ctx.db.prepare('SELECT COUNT(*) FROM label_reads').pluck().get(), 0, 'used once, then gone');
  // Rui's read of the same bytes never checks Ana's price; a different photo finds nothing.
  await read(ctx.B);
  const { useEarlierRead } = require('../src/label-read');
  ctx.db.prepare('UPDATE purchases SET label_check = NULL, label_read_cents = NULL WHERE id = ?').run(ctx.purchase.id);
  assert.strictEqual(useEarlierRead(ctx.db, ctx.purchase.id, jpeg), null, "another person's read");
  assert.strictEqual(useEarlierRead(ctx.db, ctx.purchase.id, Buffer.concat([jpeg, Buffer.from([0])])), null, 'other bytes');
});
