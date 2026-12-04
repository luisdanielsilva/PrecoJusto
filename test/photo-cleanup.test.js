const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');
const { deleteDuePhotos } = require('../src/photo-cleanup');

test('photos past their date are deleted (file and path); the price stays; future ones are kept', async (t) => {
  const { db, app } = await startApp(t, { users: [{ name: 'Ana' }] });
  const dir = app.locals.photoDir;
  fs.mkdirSync(dir, { recursive: true });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  const add = (n, deleteAfter) => {
    fs.writeFileSync(path.join(dir, `${n}.jpg`), 'x');
    db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof, photo_path, photo_delete_after)
      VALUES (?, 1, '5000112637922', 's', 100, '2026-10-01', 'label_photo', ?, ?)`).run(`pc-${n}-xxxxxxxx`, `${n}.jpg`, deleteAfter);
  };
  add('old-unverified', '2026-11-30T00:00:00Z');   // 60 days passed
  add('verified-old', '2026-12-03T00:00:00Z');     // 30 days after verification passed
  add('still-kept', '2026-12-20T00:00:00Z');
  const r = deleteDuePhotos(db, { now: new Date('2026-12-04T04:30:00Z'), dir });
  assert.strictEqual(r.deleted, 2);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['still-kept.jpg']);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM purchases').pluck().get(), 3, 'prices stay');
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM purchases WHERE photo_path IS NOT NULL').pluck().get(), 1);
  assert.strictEqual(deleteDuePhotos(db, { now: new Date('2026-12-04T04:30:00Z'), dir }).deleted, 0, 'running again deletes nothing');
});
