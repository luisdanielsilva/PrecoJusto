const { test } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { startApp } = require('./helpers');
const { authRoutes } = require('../src/auth');

async function server(t, db) {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(authRoutes(db, { send: async () => ({ sent: true }), appUrl: () => 'https://x/' }));
  const s = app.listen(0, '127.0.0.1');
  t.after(() => s.close());
  await new Promise((r) => s.once('listening', r));
  return (email, ip = '198.51.100.1') => fetch(`http://127.0.0.1:${s.address().port}/api/auth/request`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email }) });
}

test('the 6th link for the same email within an hour gets 429; another email is unaffected', async (t) => {
  const { db } = await startApp(t);
  const ask = await server(t, db);
  for (let i = 0; i < 5; i++) assert.strictEqual((await ask('ana@example.com', `198.51.100.${i}`)).status, 200);
  const r = await ask('ana@example.com', '198.51.100.99');
  assert.strictEqual(r.status, 429);
  assert.match((await r.json()).message, /vários links para este email/);
  assert.strictEqual((await ask('rui@example.com', '198.51.100.99')).status, 200);
});

test('more than 20 requests from one IP in an hour get 429, whatever the email', async (t) => {
  const { db } = await startApp(t);
  const ask = await server(t, db);
  for (let i = 0; i < 20; i++) assert.strictEqual((await ask(`p${i}@example.com`, '203.0.113.7')).status, 200);
  assert.strictEqual((await ask('new@example.com', '203.0.113.7')).status, 429);
  assert.strictEqual((await ask('new@example.com', '203.0.113.8')).status, 200, 'another IP is fine');
});

test('an hour later the email can ask again', async (t) => {
  const { db } = await startApp(t);
  const ask = await server(t, db);
  for (let i = 0; i < 5; i++) await ask('ana@example.com', `198.51.100.${i}`);
  db.prepare("UPDATE login_tokens SET created_at = '2000-01-01T00:00:00Z'").run();
  assert.strictEqual((await ask('ana@example.com')).status, 200);
});
