const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { markVerified } = require('../src/pool');

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4), ('s2', 'Lidl', 'Lidl 2', 41.6, -8.4)").run();
  ctx.db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  let n = 0;
  ctx.verify = (user, proof, day, store = 's') => {
    const id = ctx.db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof) VALUES (?, ?, '5000112637922', ?, 100, ?, ?)").run(`w-${++n}-xxxxxxxx`, user, store, day, proof).lastInsertRowid;
    markVerified(ctx.db, id, 'test');
    return ctx.db.prepare('SELECT reason, points FROM points WHERE purchase_id = ? ORDER BY reason').all(id);
  };
  return ctx;
}

test('first verified price of the week at a store gets the bonus; later ones the same week do not; receipt and label beat typed', async (t) => {
  const { verify } = await setup(t);
  assert.deepStrictEqual(verify(1, 'typed', '2026-11-30'), [{ reason: 'first_of_week', points: 3 }, { reason: 'verified_typed', points: 1 }]);
  assert.deepStrictEqual(verify(2, 'receipt', '2026-12-02'), [{ reason: 'verified_receipt', points: 2 }], 'same week, same store: no bonus');
  assert.deepStrictEqual(verify(2, 'label_photo', '2026-12-03', 's2'), [{ reason: 'first_of_week', points: 3 }, { reason: 'verified_label_photo', points: 2 }], 'another store: first again');
  assert.deepStrictEqual(verify(1, 'typed', '2026-12-08'), [{ reason: 'first_of_week', points: 3 }, { reason: 'verified_typed', points: 1 }], 'next week: first again');
});
