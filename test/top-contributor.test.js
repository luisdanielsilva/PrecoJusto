const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const tc = require('../src/top-contributor');
const { boostStatus } = require('../src/boost');

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Owner' }, { name: 'Ana' }, { name: 'Rui' }, { name: 'Eva' }] });
  const { db } = ctx;
  db.prepare("UPDATE users SET is_admin = 1 WHERE id = 1").run();
  db.prepare("UPDATE users SET alias = 'ana_b' WHERE id = 2").run();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'L', 41.55, -8.42)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite')").run();
  db.prepare("INSERT INTO boost (city, starts, ends) VALUES ('Braga', '2026-10-15', '2027-04-15')").run();
  let n = 0;
  // one verified price with a points entry of `points` at time `at`
  ctx.earn = (user, points, at, { status = 'verified' } = {}) => {
    const id = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, '1000000000001', 's', 100, ?, ?)`)
      .run(`tc-${++n}-xxxxxxxx`, user, at.slice(0, 10), status).lastInsertRowid;
    db.prepare('INSERT INTO points (user_id, purchase_id, reason, points, created_at) VALUES (?, ?, ?, ?, ?)').run(user, id, 't', points, at);
    return id;
  };
  return ctx;
}
const NOW = new Date('2026-12-01T09:00:00Z');

test('ranking: verified points in the month only; admins, banned people and unverified prices are left out; ties go to more prices, then to who got there first', async (t) => {
  const { db, earn } = await setup(t);
  earn(1, 100, '2026-11-05T10:00:00Z');                  // the owner: never ranked
  earn(2, 5, '2026-11-03T10:00:00Z'); earn(2, 5, '2026-11-20T10:00:00Z'); // Ana: 10 in 2 prices, last on the 20th
  earn(3, 10, '2026-11-10T10:00:00Z');                   // Rui: 10 in 1 price
  earn(4, 6, '2026-11-02T10:00:00Z'); earn(4, 4, '2026-11-12T10:00:00Z'); // Eva: 10 in 2 prices, last on the 12th
  earn(3, 50, '2026-10-30T10:00:00Z');                   // October: doesn't count for November
  earn(3, 50, '2026-11-15T10:00:00Z', { status: 'flagged' }); // not verified: doesn't count
  const r = tc.ranking(db, '2026-11');
  assert.deepStrictEqual(r.map((x) => [x.user_id, x.points, x.prices]), [[4, 10, 2], [2, 10, 2], [3, 10, 1]]);
  db.prepare("UPDATE users SET banned_at = '2026-11-30' WHERE id = 4").run();
  assert.strictEqual(tc.ranking(db, '2026-11')[0].user_id, 2);
});

test('a proposal waits for the month to end and for the owner; the prize budget (6 × 25 €) is never exceeded', async (t) => {
  const { db, earn } = await setup(t);
  earn(2, 20, '2026-11-03T10:00:00Z'); earn(3, 5, '2026-11-04T10:00:00Z');
  assert.match(tc.proposeWinner(db, '2026-11', { now: new Date('2026-11-30T12:00:00Z') }).reason, /not over/);
  const p = tc.proposeWinner(db, '2026-11', { now: NOW });
  assert.ok(p.ok);
  assert.deepStrictEqual([p.winner.user_id, p.winner.points, p.winner.prize_cents, p.winner.approved_at], [2, 20, 2500, null]);
  assert.strictEqual(tc.proposeWinner(db, '2026-11', { now: NOW }).already, true, 'proposed once');
  assert.strictEqual(boostStatus(db, '2026-12-01').last_winner, null, 'nothing public before approval');
  assert.strictEqual(tc.approveWinner(db, '2026-11', 1).ok, true);
  assert.deepStrictEqual(boostStatus(db, '2026-12-01').last_winner, { month: '2026-11', alias: 'ana_b' });
  assert.strictEqual(boostStatus(db, '2026-12-01').prize_left_cents, 12500);
  assert.match(tc.proposeWinner(db, '2026-09', { now: NOW }).reason, /no boost/);
  // five more months use the rest of the budget; a seventh is refused
  for (const m of ['2026-10', '2026-12', '2027-01', '2027-02', '2027-03']) {
    earn(3, 1, `${m}-10T10:00:00Z`);
    assert.ok(tc.proposeWinner(db, m, { now: new Date('2027-05-01T00:00:00Z') }).ok, m);
    assert.ok(tc.approveWinner(db, m, 1).ok, m);
  }
  earn(3, 1, '2027-04-10T10:00:00Z');
  assert.match(tc.proposeWinner(db, '2027-04', { now: new Date('2027-05-01T00:00:00Z') }).reason, /budget/);
  assert.strictEqual(tc.prizeCommitted(db, 1), 15000);
});

test('approval is refused if the ranking changed since the proposal (e.g. a price was flagged)', async (t) => {
  const { db, earn } = await setup(t);
  const id = earn(2, 20, '2026-11-03T10:00:00Z'); earn(3, 5, '2026-11-04T10:00:00Z');
  tc.proposeWinner(db, '2026-11', { now: NOW });
  db.prepare("UPDATE purchases SET status = 'flagged' WHERE id = ?").run(id);
  assert.match(tc.approveWinner(db, '2026-11', 1).reason, /ranking changed/);
  assert.ok(tc.rejectProposal(db, '2026-11'));
  assert.strictEqual(tc.proposeWinner(db, '2026-11', { now: NOW }).winner.user_id, 3);
});
