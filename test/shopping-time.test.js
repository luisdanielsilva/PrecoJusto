const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { learnShoppingTime, sendShoppingPushes, inQuiet } = require('../src/shopping-time');
const { setBasketItem } = require('../src/basket');

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c', 'Continente', 'C', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite')").run();
  let n = 0;
  ctx.trip = (iso, inStore = 1) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, created_at, in_store) VALUES (?, 1, '1000000000001', 'c', 100, ?, ?, ?)")
    .run(`st-${++n}-xxxxxxxx`, iso.slice(0, 10), iso, inStore);
  return ctx;
}

test('learns the usual weekday and time from in-store purchases only; needs 4 trips', async (t) => {
  const { db, trip } = await setup(t);
  // Saturdays (winter, Lisbon = UTC): 10:05, 10:20, 09:50; one Wednesday 18:30
  trip('2026-11-07T10:05:00Z'); trip('2026-11-07T10:30:00Z'); trip('2026-11-14T10:20:00Z');
  assert.strictEqual(learnShoppingTime(db, 1), null, '2 trips only');
  trip('2026-11-21T09:50:00Z'); trip('2026-11-25T18:30:00Z');
  trip('2026-11-26T21:00:00Z', 0); trip('2026-11-27T21:00:00Z', 0); // typed at home: ignored
  assert.deepStrictEqual(learnShoppingTime(db, 1), { weekday: 'Sat', minutes: 10 * 60 + 5, trips: 4 });
});

test('one push, 30 minutes before, on the right day; not twice; not in quiet hours', async (t) => {
  const { db, trip } = await setup(t);
  for (const d of ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28']) trip(`${d}T10:00:00Z`);
  db.prepare("INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES ('https://p/1', 1, 'k', 'a')").run();
  db.prepare("INSERT INTO notification_settings (user_id, channel, enabled) VALUES (1, 'push', 1)").run();
  setBasketItem(db, 1, '1000000000001', 'add');
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('p', 'Pingo Doce', 'P', 41.5, -8.4)").run();
  db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('1000000000001', 'Continente', '2026-12-05', 90, 't'), ('1000000000001', 'Pingo Doce', '2026-12-05', 100, 't')").run();
  const pushes = [];
  const push = async (d, uid, payload) => { pushes.push(payload); return { sent: 1 }; };
  assert.strictEqual((await sendShoppingPushes(db, { now: new Date('2026-12-04T09:30:00Z'), push })).sent, 0, 'Friday: no');
  assert.strictEqual((await sendShoppingPushes(db, { now: new Date('2026-12-05T08:30:00Z'), push })).sent, 0, 'too early');
  assert.strictEqual((await sendShoppingPushes(db, { now: new Date('2026-12-05T09:30:00Z'), push })).sent, 1);
  assert.match(pushes[0].body, /mais barato no Continente: menos 0,10/);
  assert.strictEqual((await sendShoppingPushes(db, { now: new Date('2026-12-05T09:34:00Z'), push })).sent, 0, 'once a day');
  db.prepare('DELETE FROM email_log').run();
  db.prepare("UPDATE notification_settings SET quiet_from = '09:00', quiet_to = '12:00' WHERE channel = 'push'").run();
  assert.strictEqual((await sendShoppingPushes(db, { now: new Date('2026-12-05T09:30:00Z'), push })).sent, 0, 'quiet hours');
});

test('quiet hours across midnight', () => {
  assert.strictEqual(inQuiet(23 * 60, '22:00', '08:00'), true);
  assert.strictEqual(inQuiet(7 * 60, '22:00', '08:00'), true);
  assert.strictEqual(inQuiet(12 * 60, '22:00', '08:00'), false);
});
