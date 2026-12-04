const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const users = [{ name: 'Ana', login: 'ana@example.com' }, { name: 'Rui', login: 'rui@example.com' }];

test('the Tailscale login header maps to its user', async (t) => {
  const { get } = await startApp(t, { users });
  const res = await get('/api/me', { headers: { 'Tailscale-User-Login': 'rui@example.com' } });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { id: 2, name: 'Rui', alias: null, via: 'tailscale', level: 'household', needs_alias: false, pro: false });
});

test('an unknown login and no header both give 401', async (t) => {
  const { get } = await startApp(t, { users });
  assert.strictEqual((await get('/api/me', { headers: { 'Tailscale-User-Login': 'x@example.com' } })).status, 401);
  const res = await get('/api/me');
  assert.strictEqual(res.status, 401);
  assert.strictEqual((await res.json()).error, 'unknown_user');
});

test('fallback: choosing a name sets a signed cookie that identifies the user', async (t) => {
  const { get, post } = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  assert.deepStrictEqual(await (await get('/api/users')).json(), [{ id: 1, name: 'Ana' }, { id: 2, name: 'Rui' }]);
  const set = await post('/api/me', { user_id: 1 });
  assert.strictEqual(set.status, 200);
  const cookie = set.headers.get('set-cookie');
  assert.match(cookie, /pj_user=1\./);
  assert.match(cookie, /HttpOnly/);
  const me = await get('/api/me', { headers: { cookie: cookie.split(';')[0] } });
  assert.deepStrictEqual(await me.json(), { id: 1, name: 'Ana', alias: null, via: 'cookie', level: 'household', needs_alias: false, pro: false });
});

test('a tampered cookie is ignored', async (t) => {
  const { get, post } = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const cookie = (await post('/api/me', { user_id: 1 })).headers.get('set-cookie').split(';')[0];
  const forged = cookie.replace('pj_user=1.', 'pj_user=2.');
  assert.strictEqual((await get('/api/me', { headers: { cookie: forged } })).status, 401);
  assert.strictEqual((await get('/api/me', { headers: { cookie: 'pj_user=2' } })).status, 401);
});

test('choosing an unknown user is refused', async (t) => {
  const { post } = await startApp(t, { users });
  assert.strictEqual((await post('/api/me', { user_id: 99 })).status, 400);
  assert.strictEqual((await post('/api/me', { user_id: 'x' })).status, 400);
});
