const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken, consumeLoginToken } = require('../src/auth');

async function setup(t) {
  const ctx = await startApp(t);
  return ctx;
}
const form = (t) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${encodeURIComponent(t)}`, redirect: 'manual' });

test('tokens: single use, expire after 15 minutes, unknown is refused', async (t) => {
  const { db } = await setup(t);
  const now = Date.parse('2026-12-04T10:00:00Z');
  const a = createLoginToken(db, 'ana@example.com', { now });
  assert.deepStrictEqual(consumeLoginToken(db, a, { now: now + 60000 }), { ok: true, email: 'ana@example.com' });
  assert.deepStrictEqual(consumeLoginToken(db, a, { now: now + 61000 }), { ok: false, reason: 'used' });
  const b = createLoginToken(db, 'ana@example.com', { now });
  assert.deepStrictEqual(consumeLoginToken(db, b, { now: now + 16 * 60000 }), { ok: false, reason: 'expired' });
  assert.deepStrictEqual(consumeLoginToken(db, 'nope'), { ok: false, reason: 'unknown' });
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM login_tokens WHERE token_hash = ?').pluck().get(a), 0, 'only the hash is stored');
});

test('a mail scanner opening the link (GET) does not use the token; the button (POST) logs in with a safe cookie', async (t) => {
  const { db, base, call } = await setup(t);
  const token = createLoginToken(db, 'Ana@Example.com'.toLowerCase());
  const page = await call('GET', `/entrar?t=${token}`);
  assert.match(await page.text(), /<button type="submit"/);
  assert.strictEqual(db.prepare('SELECT used_at FROM login_tokens').pluck().get(), null, 'GET used nothing');
  const res = await fetch(`${base}/entrar`, form(token));
  assert.strictEqual(res.status, 303);
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /pj_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const me = await (await call('GET', '/api/me', { headers: { cookie: cookie.split(';')[0] } })).json();
  assert.strictEqual(me.via, 'session');
  assert.strictEqual(db.prepare('SELECT email FROM users WHERE id = ?').pluck().get(me.id), 'ana@example.com');
  const again = await fetch(`${base}/entrar`, form(token));
  assert.strictEqual(again.status, 400);
  assert.match(await again.text(), /já foi usado/);
});

test('asking for a link: same answer for any valid address; bad address 400; the email carries the link', async (t) => {
  const outbox = [];
  const ctx = await startApp(t);
  const { authRoutes } = require('../src/auth');
  const express = require('express');
  const app = express();
  app.use(authRoutes(ctx.db, { send: async (m) => { outbox.push(m); return { sent: true }; }, appUrl: () => 'https://app.example/' }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/api/auth/request`;
  const ask = (email) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  assert.strictEqual((await ask('nope')).status, 400);
  const r = await (await ask('Rui@Example.com')).json();
  assert.match(r.message, /Se o email estiver certo/);
  assert.match(outbox[0].text, /https:\/\/app\.example\/entrar\?t=[A-Za-z0-9_-]{40,}/);
  assert.strictEqual(outbox[0].to, 'rui@example.com');
});

test('logout ends the session', async (t) => {
  const { db, base, call } = await setup(t);
  const token = createLoginToken(db, 'ana@example.com');
  const cookie = (await fetch(`${base}/entrar`, form(token))).headers.get('set-cookie').split(';')[0];
  await call('POST', '/api/auth/logout', { headers: { cookie } });
  assert.strictEqual((await call('GET', '/api/me', { headers: { cookie } })).status, 401);
});
