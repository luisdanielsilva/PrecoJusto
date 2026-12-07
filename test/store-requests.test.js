// "Pedido na loja" (owner, 2026-12-07, #234).
const { test } = require('node:test');
const assert = require('node:assert');
const { openDb, migrate } = require('../src/db');
const sr = require('../src/store-requests');
const { pointsSummary } = require('../src/points');

const TODAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T10:00:00Z');
const old = '2026-11-20';
const E = Object.fromEntries('ABCDEF'.split('').map((c, i) => [c, `1000000${i}`]));
const L = (ean) => Object.keys(E).find((c) => E[c] === ean);

function setup() {
  const db = openDb(':memory:');
  migrate(db);
  for (const n of ['Ana', 'Rui', 'Eva']) db.prepare("INSERT INTO users (name, alias, email) VALUES (?, ?, ?)").run(n, n, `${n}@x`);
  db.prepare("INSERT INTO stores (id, name, chain, lat, lon, city) VALUES ('s1', 'Pingo Doce Centro', 'Pingo Doce', 41.5, -8.4, 'Braga')").run();
  db.prepare("INSERT INTO stores (id, name, chain, lat, lon, city) VALUES ('s2', 'Lidl Sul', 'Lidl', 41.5, -8.41, 'Braga')").run();
  for (const e of ['A', 'B', 'C', 'D', 'E', 'F']) db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(E[e], `Produto ${e}`);
  return db;
}
let k = 0;
function price(db, { user, ean, store = 's1', day = TODAY, cents = 100, inStore = 1 }) {
  return db.prepare('INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, in_store) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(`c${++k}xxxxxxxx`, user, E[ean], store, cents, day, inStore).lastInsertRowid;
}
// A city basket: Ana and Rui buy A–E twice each (E at another store only, so never asked for at s1).
function basket(db) {
  for (const u of [1, 2]) for (const e of ['A', 'B', 'C', 'D']) { price(db, { user: u, ean: e, day: '2026-11-01', inStore: 0 }); price(db, { user: u, ean: e, day: e === 'D' ? TODAY : old, inStore: 0 }); }
  for (const u of [1, 2]) for (let i = 0; i < 2; i++) price(db, { user: u, ean: 'E', store: 's2', day: old, inStore: 0 });
}

test('asks for basket products whose last price at this store is over a week old, oldest first, at most 3', () => {
  const db = setup(); basket(db);
  price(db, { user: 3, ean: 'B', day: '2026-11-25', inStore: 0 }); // B is newer
  const r = sr.onPrice(db, price(db, { user: 3, ean: 'F' }), { now: NOW, today: TODAY });
  assert.ok(r.request);
  assert.strictEqual(r.points, 0);
  assert.deepStrictEqual(r.request.items.map((i) => L(i.ean)), ['A', 'C', 'B']);
  assert.strictEqual(r.request.store, 'Pingo Doce Centro');
  assert.strictEqual(r.request.expires_at, NOW + sr.OPEN_MS);
  // Not D (priced today), not E (no price at this store), not F (not in the basket).
});

test('no ask unless the price is saved inside the store, today', () => {
  const db = setup(); basket(db);
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'F', inStore: 0 }), { now: NOW, today: TODAY }).request, null);
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'F', day: '2026-12-06' }), { now: NOW, today: TODAY }).request, null);
});

test('one ask per store per day, two a day at most; nothing when nothing is stale', () => {
  const db = setup(); basket(db);
  assert.ok(sr.onPrice(db, price(db, { user: 3, ean: 'F' }), { now: NOW, today: TODAY }).request);
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'F', cents: 101 }), { now: NOW, today: TODAY }).request, null);
  const fresh = setup();
  assert.strictEqual(sr.onPrice(fresh, price(fresh, { user: 3, ean: 'F' }), { now: NOW, today: TODAY }).request, null, 'nothing bought before');
});

test('no city basket yet: your own basket, else whatever you have bought', () => {
  const db = setup();
  price(db, { user: 3, ean: 'A', day: old, inStore: 0 });
  price(db, { user: 3, ean: 'B', day: '2026-11-10', inStore: 0 });
  price(db, { user: 3, ean: 'B', day: '2026-11-11', inStore: 0 });
  price(db, { user: 3, ean: 'C', day: TODAY, store: 's2', inStore: 0 });
  const r = sr.onPrice(db, price(db, { user: 3, ean: 'F' }), { now: NOW, today: TODAY });
  assert.deepStrictEqual(r.request.items.map((i) => L(i.ean)), ['B'], 'own basket (2+ times) first');
  const db2 = setup();
  price(db2, { user: 3, ean: 'A', day: old, inStore: 0 });
  price(db2, { user: 3, ean: 'C', day: '2026-11-01', inStore: 0 });
  const r2 = sr.onPrice(db2, price(db2, { user: 3, ean: 'F' }), { now: NOW, today: TODAY });
  assert.deepStrictEqual(r2.request.items.map((i) => L(i.ean)), ['C', 'A'], 'then anything bought, oldest first');
});

test('answering in the store before leaving earns 5 points each; late, elsewhere or flagged earns nothing', () => {
  const db = setup(); basket(db);
  sr.onPrice(db, price(db, { user: 3, ean: 'F' }), { now: NOW, today: TODAY });
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'A' }), { now: NOW + 60000, today: TODAY }).points, 5);
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'A', cents: 102 }), { now: NOW + 90000, today: TODAY }).points, 0, 'once');
  const flagged = price(db, { user: 3, ean: 'C' });
  db.prepare("UPDATE purchases SET status = 'flagged' WHERE id = ?").run(flagged);
  assert.strictEqual(sr.onPrice(db, flagged, { now: NOW + 100000, today: TODAY }).points, 0);
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'B' }), { now: NOW + sr.OPEN_MS + 1, today: TODAY }).points, 0, 'left the store');
  const open = sr.openRequest(db, 3, { now: NOW + 120000 });
  assert.deepStrictEqual(open.items.map((i) => [L(i.ean), i.done]), [['A', true], ['B', false], ['C', false]]);
  assert.strictEqual(sr.requestPoints(db, 3), 5);
  // A price inside another store: they left, so the rest of the ask closes.
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'C', store: 's2' }), { now: NOW + 130000, today: TODAY }).points, 0, 'other store');
  assert.strictEqual(sr.onPrice(db, price(db, { user: 3, ean: 'C', cents: 103 }), { now: NOW + 140000, today: TODAY }).points, 0, 'closed');
  const s = pointsSummary(db, 3, { now: NOW });
  assert.strictEqual(s.request_total, 5);
  assert.ok(s.by_reason.some((x) => x.reason === 'store_request' && x.points === 5));
  assert.strictEqual(s.rules.store_request, 5);
  // Deleting the answer takes the points away.
  db.prepare("UPDATE purchases SET deleted_at = 'x' WHERE ean = '10000000' AND user_id = 3 AND store_id = 's1'").run();
  assert.strictEqual(sr.requestPoints(db, 3), 0);
});
