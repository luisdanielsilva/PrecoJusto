const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { runVerification, verifyByLabel } = require('../src/pool');

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  ctx.A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  ctx.B = { headers: { 'Tailscale-User-Login': 'b@x' } };
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s1', 'Lidl', 'Lidl', 41.5, -8.4), ('s2', 'Lidl', 'Lidl 2', 41.6, -8.4)").run();
  await ctx.post('/api/scan', { code: '5000112637922' }, ctx.A);
  let n = 0;
  ctx.buy = async (who, cents, day, store = 's1') => (await (await ctx.post('/api/purchase', { client_id: `v-${++n}-xxxxxxxx`, ean: '5000112637922', store_id: store, price_cents: cents, day }, who)).json()).purchase;
  ctx.status = (id) => ctx.db.prepare('SELECT status FROM purchases WHERE id = ?').pluck().get(id);
  return ctx;
}

test('a second person at the same store within 7 days and 2 % verifies both; and records their last contribution', async (t) => {
  const { buy, status, A, B, db } = await setup(t);
  const a = await buy(A, 100, '2026-11-28');
  assert.strictEqual(status(a.id), 'pending');
  const b = await buy(B, 101, '2026-12-03');
  assert.strictEqual(status(a.id), 'verified');
  assert.strictEqual(status(b.id), 'verified');
  assert.ok(db.prepare('SELECT last_contribution FROM users WHERE id = 1').pluck().get());
});

test('not verified: same person, another store, more than 7 days, more than 2 % apart', async (t) => {
  const { buy, status, A, B } = await setup(t);
  const a = await buy(A, 100, '2026-11-20');
  await buy(A, 100, '2026-11-21');                 // same person
  await buy(B, 100, '2026-11-21', 's2');           // another store
  await buy(B, 100, '2026-11-29');                 // 9 days later
  await buy(B, 103, '2026-11-22');                 // 3 % apart
  assert.strictEqual(status(a.id), 'pending');
});

test('a flagged price is never verified, even when confirmed', async (t) => {
  const { buy, status, A, B, db } = await setup(t);
  const a = await buy(A, 500, '2026-12-01');
  db.prepare("UPDATE purchases SET status = 'flagged' WHERE id = ?").run(a.id);
  const b = await buy(B, 500, '2026-12-02');
  assert.strictEqual(status(a.id), 'flagged');
  assert.strictEqual(status(b.id), 'pending');
});

test('a receipt verifies; a label photo verifies only when the read price matches, and its deletion moves to 30 days', async (t) => {
  const { buy, status, A, db } = await setup(t);
  const r = await buy(A, 100, '2026-12-01');
  db.prepare("UPDATE purchases SET proof = 'receipt' WHERE id = ?").run(r.id);
  assert.strictEqual(runVerification(db, r.id).rule, 'receipt');
  const l = await buy(A, 129, '2026-12-02');
  db.prepare("UPDATE purchases SET proof = 'label_photo', photo_path = 'x.jpg', photo_delete_after = '2027-01-31T00:00:00Z' WHERE id = ?").run(l.id);
  assert.deepStrictEqual(verifyByLabel(db, l.id, 139), { verified: false, mismatch: true });
  assert.strictEqual(verifyByLabel(db, l.id, 129).verified, true);
  assert.strictEqual(status(l.id), 'verified');
  const days = (Date.parse(db.prepare('SELECT photo_delete_after FROM purchases WHERE id = ?').pluck().get(l.id)) - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days < 30.1);
});
