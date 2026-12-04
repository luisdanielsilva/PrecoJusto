const { test } = require('node:test');
const assert = require('node:assert');
const jpeg = require('jpeg-js');
const { startApp } = require('./helpers');
const { photoHash, photoDistance, DUPLICATE_BITS } = require('../src/photo-hash');
const { markVerified } = require('../src/pool');

// A label-like synthetic scene: coloured blocks and bars on a gradient, different for each seed.
function scene(seed, w = 240, h = 180) {
  let s = seed * 7919; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const rects = Array.from({ length: 25 }, () => [r() * w, r() * h, r() * w / 3, r() * h / 5, r() * 255, r() * 255, r() * 255]);
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = [200 * (x / w), 150, 100 * (y / h)];
    for (const [rx, ry, rw, rh, a, b, cc] of rects) if (x >= rx && x < rx + rw && y >= ry && y < ry + rh) c = [a, b, cc];
    data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  return { width: w, height: h, data };
}
const crop = (img, f) => {
  const x0 = Math.round(img.width * f); const y0 = Math.round(img.height * f); const w = img.width - 2 * x0; const h = img.height - 2 * y0;
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) img.data.copy(data, y * w * 4, ((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x0 + w) * 4);
  return { width: w, height: h, data };
};
const half = (img) => {
  const w = img.width >> 1; const h = img.height >> 1; const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.copy(data, (y * w + x) * 4, ((2 * y) * img.width + 2 * x) * 4, ((2 * y) * img.width + 2 * x + 1) * 4);
  return { width: w, height: h, data };
};
const enc = (img, q = 90) => jpeg.encode(img, q).data;

test('a re-encoded, resized or cropped copy is caught; different photos are not', () => {
  for (const seed of [1, 2, 3, 4]) {
    const a = scene(seed); const h = photoHash(enc(a));
    assert.match(h, /^[0-9a-f]{64}(,[0-9a-f]{64}){4}$/);
    assert.ok(photoDistance(h, photoHash(enc(jpeg.decode(enc(a)), 35))) <= DUPLICATE_BITS, `re-encoded at low quality (seed ${seed})`);
    assert.ok(photoDistance(h, photoHash(enc(half(a)))) <= DUPLICATE_BITS, `half size (seed ${seed})`);
    assert.ok(photoDistance(h, photoHash(enc(crop(a, 0.05), 80))) <= DUPLICATE_BITS, `5 % cropped (seed ${seed})`);
    assert.ok(photoDistance(h, photoHash(enc(crop(a, 0.12), 80))) <= DUPLICATE_BITS, `12 % cropped (seed ${seed})`);
    assert.ok(photoDistance(photoHash(enc(crop(a, 0.1))), h) <= DUPLICATE_BITS, 'the original after its crop');
  }
  let closest = 64;
  for (let s = 1; s <= 12; s++) for (let t = s + 1; t <= 12; t++) closest = Math.min(closest, photoDistance(photoHash(enc(scene(s))), photoHash(enc(scene(t)))));
  assert.ok(closest > DUPLICATE_BITS * 1.5, `different photos stay well apart (closest ${closest})`);
  assert.strictEqual(photoHash(Buffer.from('not a jpeg')), null);
});

test('the same label photo uploaded twice earns once: the copy counts as a typed price, with no cents', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const { db } = ctx;
  const A = { 'Tailscale-User-Login': 'a@x' };
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'L', 41.55, -8.42)").run();
  db.prepare("INSERT INTO boost (city, starts, ends) VALUES ('Braga', '2026-12-01', '2026-12-31')").run();
  const ids = ['1000000000011', '1000000000012', '1000000000013'].map((ean, i) => {
    db.prepare("INSERT INTO products (ean, name, brand) VALUES (?, 'Leite', 'Mimosa')").run(ean);
    return db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, 1, ?, 's', 100, '2026-12-04')`).run(`ph-${i}-xxxxxxxx`, ean).lastInsertRowid;
  });
  const up = async (id, body) => (await fetch(`${ctx.base}/api/purchase/${id}/photo`, { method: 'POST', headers: { 'content-type': 'image/jpeg', ...A }, body })).json();
  const a = scene(9);
  assert.strictEqual((await up(ids[0], enc(a))).duplicate, false);
  assert.strictEqual((await up(ids[1], enc(crop(jpeg.decode(enc(a)), 0.08), 60))).duplicate, true, 'a cropped, re-encoded copy');
  assert.strictEqual((await up(ids[2], enc(scene(10)))).duplicate, false, 'a different photo');
  assert.strictEqual(db.prepare('SELECT photo_dupe_of FROM purchases WHERE id = ?').pluck().get(ids[1]), ids[0]);
  for (const id of ids) markVerified(db, id, 't');
  const ledger = (id) => db.prepare('SELECT reason, cents FROM points WHERE purchase_id = ? ORDER BY reason').all(id).map((e) => `${e.reason}:${e.cents}`);
  assert.ok(ledger(ids[0]).includes('verified_label_photo:0') && ledger(ids[0]).includes('boost_gap:5'));
  assert.ok(ledger(ids[1]).includes('verified_typed:0'), 'the copy weighs as typed');
  assert.ok(!ledger(ids[1]).some((e) => e.startsWith('boost')), 'and earns no cents');
  assert.ok(ledger(ids[2]).includes('boost_gap:5'));
});
