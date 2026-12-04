const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { payoutReport, recordPayouts, markPaid } = require('../src/payouts');
const { markVerified } = require('../src/pool');

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }, { name: 'Eva' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'L', 41.55, -8.42)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite')").run();
  let n = 0;
  ctx.cents = (user, cents, at, status = 'verified') => {
    const id = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, '1000000000001', 's', 100, ?, ?)`)
      .run(`po-${++n}-xxxxxxxx`, user, at.slice(0, 10), status).lastInsertRowid;
    db.prepare("INSERT INTO points (user_id, purchase_id, reason, points, cents, created_at) VALUES (?, ?, 'boost_gap', 0, ?, ?)").run(user, id, cents, at);
    return id;
  };
  return ctx;
}

test('the report matches the ledger to the cent; under 5 € carries over; paid amounts are never paid again', async (t) => {
  const { db, cents } = await setup(t);
  for (let i = 0; i < 123; i++) cents(1, 5, '2026-11-10T10:00:00Z');   // Ana 6,15 €
  for (let i = 0; i < 61; i++) cents(2, 8, '2026-11-11T10:00:00Z');    // Rui 4,88 € (pro): under the minimum
  cents(3, 5, '2026-11-12T10:00:00Z');                                  // Eva 0,05 €
  cents(3, 5, '2026-11-13T10:00:00Z', 'flagged');                       // not verified: never paid
  cents(1, 5, '2026-12-02T10:00:00Z');                                  // December: not in November's report
  const nov = payoutReport(db, '2026-11');
  assert.strictEqual(nov.ledger_cents, 615 + 488 + 5);
  assert.strictEqual(nov.balanced, true);
  assert.deepStrictEqual(nov.rows.map((r) => [r.user_id, r.due_cents, r.carried_cents]), [[1, 615, 0], [2, 0, 488], [3, 0, 5]]);
  assert.strictEqual(nov.unverified_cents, 5);
  assert.deepStrictEqual(recordPayouts(db, '2026-11'), { ok: true, recorded: 1, cents: 615 });
  assert.strictEqual(recordPayouts(db, '2026-11').ok, false, 'once per month');
  // December: Rui crosses 5 € with what he carried; Ana's November payout is not paid again
  for (let i = 0; i < 2; i++) cents(2, 8, '2026-12-05T10:00:00Z');
  const dec = payoutReport(db, '2026-12');
  assert.strictEqual(dec.balanced, true);
  const row = (u) => dec.rows.find((r) => r.user_id === u);
  assert.deepStrictEqual([row(1).paid_before_cents, row(1).due_cents, row(1).carried_cents], [615, 0, 5]);
  assert.deepStrictEqual([row(2).due_cents, row(2).carried_cents], [504, 0]);
  assert.strictEqual(dec.totals.paid_before_cents + dec.totals.due_cents + dec.totals.carried_cents, dec.ledger_cents);
  assert.strictEqual(recordPayouts(db, '2026-11').ok, false, 'no going back to an earlier month');
});

test('payouts are marked paid only with a method, once; a top-contributor prize shows in the report', async (t) => {
  const { db, cents } = await setup(t);
  for (let i = 0; i < 100; i++) cents(1, 5, '2026-11-10T10:00:00Z');
  recordPayouts(db, '2026-11');
  const id = db.prepare('SELECT id FROM payouts').pluck().get();
  assert.match(markPaid(db, id, {}).reason, /method/);
  assert.deepStrictEqual(markPaid(db, id, { method: 'gift_card', reference: 'card 1' }), { ok: true });
  assert.strictEqual(markPaid(db, id, { method: 'gift_card' }).ok, false);
  db.prepare("INSERT INTO boost (city, starts, ends) VALUES ('Braga', '2026-11-01', '2027-04-30')").run();
  db.prepare("INSERT INTO monthly_winner (month, boost_id, user_id, points, prize_cents, approved_at) VALUES ('2026-11', 1, 1, 9, 2500, '2026-12-01')").run();
  assert.deepStrictEqual(payoutReport(db, '2026-11').prizes.map((p) => [p.month, p.prize_cents]), [['2026-11', 2500]]);
});

test('the boost rule and the report agree end to end', async (t) => {
  const { db } = await setup(t);
  db.prepare("INSERT INTO boost (city, starts, ends) VALUES ('Braga', '2026-01-01', '2099-12-31')").run();
  db.prepare("UPDATE products SET brand = 'Mimosa'").run();
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 7; i++) {
    db.prepare("INSERT INTO products (ean, name, brand) VALUES (?, 'P', 'Mimosa')").run(`20000000000${10 + i}`);
    const id = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, 1, ?, 's', 100, ?)`).run(`e2e-${i}-xxxxxxxx`, `20000000000${10 + i}`, today).lastInsertRowid;
    markVerified(db, id, 't');
  }
  const month = today.slice(0, 7);
  const r = payoutReport(db, month);
  assert.strictEqual(r.ledger_cents, 35);
  assert.strictEqual(r.balanced, true);
  assert.strictEqual(r.rows[0].carried_cents, 35);
});
