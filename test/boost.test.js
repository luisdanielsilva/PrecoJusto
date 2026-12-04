const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { markVerified } = require('../src/pool');
const { boostStatus } = require('../src/boost');

async function setup(t, budget = 30000) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s1', 'Lidl', 'L1', 41.5, -8.4), ('s2', 'Lidl', 'L2', 41.6, -8.4)").run();
  db.prepare("INSERT INTO products (ean, name, brand) VALUES ('1000000000001', 'Leite', 'Mimosa'), ('1000000000002', 'Leite Milbona', 'Milbona')").run();
  db.prepare("INSERT INTO boost (city, starts, ends, gaps_cents) VALUES ('Braga', '2026-12-01', '2026-12-31', ?)").run(budget);
  let n = 0;
  ctx.verify = (user, ean, store, day = '2026-12-04') => {
    const id = db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof) VALUES (?, ?, ?, ?, 100, ?, 'typed')").run(`bo-${++n}-xxxxxxxx`, user, ean, store, day).lastInsertRowid;
    markVerified(db, id, 't');
    return db.prepare("SELECT COALESCE(SUM(cents), 0) FROM points WHERE purchase_id = ?").pluck().get(id);
  };
  return ctx;
}

test('5 cents only for the first verified price of a national-brand product at a store, during the boost', async (t) => {
  const { verify } = await setup(t);
  assert.strictEqual(verify(1, '1000000000001', 's1'), 5);
  assert.strictEqual(verify(2, '1000000000001', 's1'), 0, 'second price at the same store');
  assert.strictEqual(verify(2, '1000000000001', 's2'), 5, 'another store is a new gap');
  assert.strictEqual(verify(1, '1000000000002', 's1'), 0, 'own brand earns no cents');
  assert.strictEqual(verify(1, '1000000000001', 's2', '2027-01-05') , 0, 'after the end date');
});

test('never a cent beyond the budget; the public counter shows what is left and the end date', async (t) => {
  const { db, verify, get } = await setup(t, 10);
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s3', 'Lidl', 'L3', 41.7, -8.4)").run();
  assert.deepStrictEqual([verify(1, '1000000000001', 's1'), verify(1, '1000000000001', 's2'), verify(1, '1000000000001', 's3')], [5, 5, 0]);
  const s = boostStatus(db, '2026-12-04');
  assert.deepStrictEqual([s.active, s.gaps_spent_cents, s.gaps_left_cents, s.ends], [true, 10, 0, '2026-12-31']);
  const pub = await (await get('/api/boost')).json();
  assert.strictEqual(pub.ends, '2026-12-31');
});
