const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { markVerified } = require('../src/pool');

const square = (lon, lat, d = 0.0003) => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]];

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Pro' }] });
  const { db } = ctx;
  db.prepare('UPDATE users SET is_pro = 1 WHERE id = 1').run();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon, outline) VALUES ('s', 'Lidl', 'L', 41.55, -8.42, ?)").run(JSON.stringify({ type: 'polygon', ring: square(-8.42, 41.55) }));
  db.prepare("INSERT INTO boost (city, starts, ends) VALUES ('Braga', '2026-12-01', '2026-12-31')").run();
  let n = 0;
  ctx.scan = (over) => {
    db.prepare(`INSERT INTO products (ean, name, brand) VALUES (?, 'Leite', 'Mimosa') ON CONFLICT DO NOTHING`).run(over.ean);
    const row = { proof: 'label_photo', photo_path: 'x.jpg', gps_lat: 41.55, gps_lon: -8.42, gps_at: '2026-12-04T10:00:00Z', photo_at: '2026-12-04T10:01:00Z', ...over };
    const id = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof, photo_path, gps_lat, gps_lon, gps_at, photo_at)
      VALUES (?, 1, ?, 's', 100, '2026-12-04', ?, ?, ?, ?, ?, ?)`).run(`pr-${++n}-xxxxxxxx`, row.ean, row.proof, row.photo_path, row.gps_lat, row.gps_lon, row.gps_at, row.photo_at).lastInsertRowid;
    markVerified(db, id, 't');
    return { cents: db.prepare('SELECT COALESCE(SUM(cents), 0) FROM points WHERE purchase_id = ?').pluck().get(id), check: db.prepare('SELECT pro_check FROM purchases WHERE id = ?').pluck().get(id) };
  };
  return ctx;
}

test('a pro scanner inside the store with a fresh photo earns 8 c; outside, without a photo, or with a stale fix earns nothing', async (t) => {
  const { scan } = await setup(t);
  assert.deepStrictEqual(scan({ ean: '1000000000001' }), { cents: 8, check: 'ok' });
  assert.deepStrictEqual(scan({ ean: '1000000000002', gps_lat: 41.5545 }), { cents: 0, check: 'GPS not inside the store' }, '~50 m outside (beyond the 40 m allowance)');
  assert.deepStrictEqual(scan({ ean: '1000000000003', gps_lat: 41.5505 }), { cents: 8, check: 'ok' }, 'just outside the wall: within the indoor-GPS allowance');
  assert.deepStrictEqual(scan({ ean: '1000000000004', proof: 'typed', photo_path: null }), { cents: 0, check: 'no in-app label photo' });
  assert.deepStrictEqual(scan({ ean: '1000000000005', photo_at: '2026-12-04T10:20:00Z' }), { cents: 0, check: 'photo time and GPS time more than 5 minutes apart' });
});
