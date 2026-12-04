const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { openMissions } = require('../src/missions');
const { markVerified } = require('../src/pool');

test('stale prices are missions; refreshing one earns +5 points and removes it from the list', async (t) => {
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl Braga', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Azeite'), ('1000000000002', 'Leite')").run();
  let n = 0;
  const verified = (ean, day) => { const id = db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof) VALUES (?, 1, ?, 's', 100, ?, 'typed')").run(`ms-${++n}-xxxxxxxx`, ean, day).lastInsertRowid; markVerified(db, id, 't'); return id; };
  verified('1000000000001', '2026-10-01');  // olive oil: stale
  verified('1000000000002', '2026-11-25');  // milk: fresh
  assert.deepStrictEqual(openMissions(db, { today: '2026-12-04' }).map((m) => [m.name, m.store, m.last_checked]), [['Azeite', 'Lidl Braga', '2026-10-01']]);
  const id = verified('1000000000001', '2026-12-04');
  assert.ok(db.prepare("SELECT 1 FROM points WHERE purchase_id = ? AND reason = 'mission' AND points = 5").get(id));
  assert.deepStrictEqual(openMissions(db, { today: '2026-12-04' }), []);
  const api = await (await get('/api/missions', { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.strictEqual(api.points, 5);
});
