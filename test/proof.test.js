const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('every price has a proof type (old ones become typed) and a status; bad values are refused', async (t) => {
  const { db, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('s', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  await post('/api/scan', { code: '5000112637922' }, A);
  await post('/api/purchase', { client_id: 'proof-1-xxxxxxxx', ean: '5000112637922', store_id: 's', price_cents: 100 }, A);
  assert.deepStrictEqual(db.prepare('SELECT proof, status FROM purchases').get(), { proof: 'typed', status: 'pending' });
  assert.throws(() => db.prepare("UPDATE purchases SET proof = 'guess'").run(), /CHECK/);
  assert.throws(() => db.prepare("UPDATE purchases SET status = 'maybe'").run(), /CHECK/);
});
