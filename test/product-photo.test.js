// A photo of a new product's package (owner request 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startApp } = require('./helpers');

// A tiny valid JPEG with an EXIF segment that must be stripped.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08]), Buffer.from('Exif\0\0'), Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0x02, 0xff, 0xd9])]);

test('a package photo: saved without metadata, shown as the product picture, never says who took it', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'r@x' }] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-pp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ctx.app.locals.photoDir = dir;
  ctx.db.prepare("INSERT INTO products (ean, off_status) VALUES ('8411135670198', 'not_found')").run();
  const A = { 'Tailscale-User-Login': 'a@x', 'content-type': 'image/jpeg' };
  const send = (headers) => fetch(`${ctx.base}/api/product/8411135670198/photo`, { method: 'POST', headers, body: JPEG });
  const res = await send(A);
  assert.strictEqual(res.status, 201);
  const { product } = await res.json();
  assert.strictEqual(product.photo, true);
  assert.strictEqual(product.image_url, 'api/product/8411135670198/photo');
  assert.ok(!('photo_by' in product) && !('photo_path' in product));
  const files = fs.readdirSync(path.join(dir, 'products'));
  assert.strictEqual(files.length, 1);
  assert.ok(!fs.readFileSync(path.join(dir, 'products', files[0])).includes(Buffer.from('Exif')), 'EXIF stripped');
  const img = await ctx.get('/api/product/8411135670198/photo', { headers: { 'Tailscale-User-Login': 'r@x' } });
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/jpeg');
  assert.strictEqual((await send({ ...A, 'Tailscale-User-Login': 'r@x' })).status, 409, 'someone else cannot replace it');
  assert.strictEqual((await send(A)).status, 201, 'the same person can retake it');
  assert.strictEqual(fs.readdirSync(path.join(dir, 'products')).length, 1, 'the old file is removed');
  ctx.db.prepare("UPDATE products SET image_url = 'https://images.openfoodfacts.org/x.jpg' WHERE ean = '8411135670198'").run();
  assert.strictEqual((await send(A)).status, 409, 'a product with a picture already');
});
