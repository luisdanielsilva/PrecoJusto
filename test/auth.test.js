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
  assert.match(r.message, /Se o email estiver certo, vais receber um código e um link/);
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

// The code from the email signs in the app it is typed into (the home-screen app never receives the link).
function codeApp(t, ctx) {
  const outbox = [];
  const { authRoutes } = require('../src/auth');
  const express = require('express');
  const app = express();
  app.use(authRoutes(ctx.db, { send: async (m) => { outbox.push(m); return { sent: true }; }, appUrl: () => 'https://app.example/', limiter: null }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  const ready = new Promise((r) => server.once('listening', r));
  const url = (p) => `http://127.0.0.1:${server.address().port}${p}`;
  const post = (p, body) => fetch(url(p), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const codeOf = (m) => m.text.match(/código para entrar no Preços: (\d{6})/)[1];
  return { outbox, ready, post, codeOf };
}

test('the email carries a 6-digit code; typing it signs in with a session, once', async (t) => {
  const ctx = await startApp(t);
  const { outbox, ready, post, codeOf } = codeApp(t, ctx);
  await ready;
  await post('/api/auth/request', { email: 'Rui@Example.com' });
  const code = codeOf(outbox[0]);
  assert.match(outbox[0].text, /entrar\?t=/, 'the link is still there');
  assert.match(outbox[0].html, new RegExp(code));
  const ok = await post('/api/auth/code', { email: 'rui@example.com ', code: `${code.slice(0, 3)} ${code.slice(3)}` });
  assert.strictEqual(ok.status, 200);
  const cookie = ok.headers.get('set-cookie');
  assert.match(cookie, /pj_session=.+HttpOnly/);
  const me = await (await ctx.get('/api/me', { headers: { cookie: cookie.split(';')[0] } })).json();
  assert.strictEqual(ctx.db.prepare('SELECT email FROM users WHERE id = ?').pluck().get(me.id), 'rui@example.com');
  const again = await post('/api/auth/code', { email: 'rui@example.com', code });
  assert.strictEqual(again.status, 400);
  assert.strictEqual((await again.json()).error, 'code_expired', 'single use: the link and the code are one login');
});

test('code guessing is bounded: wrong email, older code, 5 tries per code, 10 per day', async (t) => {
  const { createLogin, consumeLoginCode, consumeLoginToken } = require('../src/auth');
  const { db } = await startApp(t);
  const now = Date.now();
  const wrongOf = (c) => String((Number(c) + 1) % 1000000).padStart(6, '0');
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', '12345').reason, 'bad');
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', '123456').reason, 'expired', 'no login asked for');

  const first = createLogin(db, 'ana@example.com', { now });
  assert.strictEqual(consumeLoginCode(db, 'rui@example.com', first.code, { now }).ok, false, 'code belongs to its address');
  const second = createLogin(db, 'ana@example.com', { now });
  db.prepare("UPDATE login_tokens SET created_at = '2000-01-01T00:00:00Z' WHERE token_hash = (SELECT token_hash FROM login_tokens ORDER BY rowid LIMIT 1)").run();
  if (first.code !== second.code) assert.strictEqual(consumeLoginCode(db, 'ana@example.com', first.code, { now }).reason, 'wrong', 'only the newest code works');

  for (let i = 0; i < 4; i++) assert.strictEqual(consumeLoginCode(db, 'ana@example.com', wrongOf(second.code), { now }).reason, 'wrong');
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', second.code, { now }).reason, 'expired', '5 wrong tries end the code');
  assert.strictEqual(consumeLoginToken(db, second.token, { now }).ok, true, 'the link still works');

  for (let n = 0; n < 2; n++) {
    const l = createLogin(db, 'ana@example.com', { now });
    for (let i = 0; i < 5; i++) consumeLoginCode(db, 'ana@example.com', wrongOf(l.code), { now });
  }
  const last = createLogin(db, 'ana@example.com', { now });
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', last.code, { now }).reason, 'locked', '10+ wrong codes in a day');
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', last.code, { now: now + 25 * 3600000 }).reason, 'expired', 'a day later: unlocked, this code has expired');

  const late = createLogin(db, 'ana@example.com', { now: now + 25 * 3600000 });
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', late.code, { now: now + 25 * 3600000 }).ok, true);
});

test('codes expire with the link (15 minutes)', async (t) => {
  const { createLogin, consumeLoginCode } = require('../src/auth');
  const { db } = await startApp(t);
  const now = Date.now();
  const l = createLogin(db, 'ana@example.com', { now });
  assert.strictEqual(consumeLoginCode(db, 'ana@example.com', l.code, { now: now + 16 * 60000 }).reason, 'expired');
});

test('a new account emits user:created once; picking the alias emits user:alias (the owner\'s Telegram message)', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const seen = [];
  ctx.events.on('user:created', (id) => seen.push(['created', id]));
  ctx.events.on('user:alias', (id) => seen.push(['alias', id]));
  const login = async () => {
    const res = await fetch(`${ctx.base}/entrar`, form(createLoginToken(ctx.db, 'nova@example.com')));
    return res.headers.get('set-cookie').split(';')[0];
  };
  const cookie = await login();
  await login();
  const id = ctx.db.prepare("SELECT id FROM users WHERE email = 'nova@example.com'").pluck().get();
  assert.deepStrictEqual(seen, [['created', id]], 'signing in again is not a new account');
  assert.strictEqual((await ctx.post('/api/me/alias', { alias: 'x' }, { headers: { cookie } })).status, 400);
  assert.strictEqual((await ctx.post('/api/me/alias', { alias: 'Poupadora' }, { headers: { cookie } })).status, 200);
  assert.deepStrictEqual(seen, [['created', id], ['alias', id]]);
});
