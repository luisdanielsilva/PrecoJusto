const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { pushToUser } = require('../src/push');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const sub = (n) => ({ endpoint: `https://web.push.apple.com/abc${n}`, keys: { p256dh: 'BPk'.padEnd(87, 'x'), auth: 'auth'.padEnd(22, 'y') } });

test('subscribe turns push on; a 410 from the push service removes the subscription; others still get it', async (t) => {
  const { db, post, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  assert.strictEqual((await (await get('/api/settings', A)).json()).channels.length, 2, 'email channels unchanged');
  assert.strictEqual((await post('/api/push/subscribe', sub(1), A)).status, 201);
  assert.strictEqual((await post('/api/push/subscribe', sub(2), A)).status, 201);
  assert.strictEqual((await post('/api/push/subscribe', { endpoint: 'http://insecure', keys: {} }, A)).status, 400);
  const sent = [];
  const send = async (s, payload) => { if (s.endpoint.endsWith('abc1')) { const e = new Error('gone'); e.statusCode = 410; throw e; } sent.push(JSON.parse(payload)); };
  const r = await pushToUser(db, 1, { title: 'T', body: 'B' }, { send });
  assert.deepStrictEqual([r.sent, r.removed, r.failed], [1, 1, 0]);
  assert.deepStrictEqual(sent, [{ title: 'T', body: 'B' }]);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM push_subscriptions').pluck().get(), 1);
});

test('without VAPID keys the test push says so instead of failing silently', async (t) => {
  const { post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const saved = [process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY];
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
  t.after(() => { if (saved[0]) process.env.VAPID_PUBLIC_KEY = saved[0]; if (saved[1]) process.env.VAPID_PRIVATE_KEY = saved[1]; });
  const r = await post('/api/push/test', {}, A);
  assert.strictEqual(r.status, 503);
  assert.match((await r.json()).reason, /VAPID/);
});

test('the service worker shows pushes and opens the app on tap', async (t) => {
  const { get } = await startApp(t);
  const sw = await (await get('/sw.js')).text();
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /showNotification/);
  assert.match(sw, /notificationclick/);
});
