// Every route the app has, without a session: writes must say 401, internal routes 403.
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

function listRoutes(stack, prefix = '') {
  const out = [];
  for (const layer of stack) {
    if (layer.route) {
      for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: prefix + layer.route.path });
    } else if (layer.name === 'router' && layer.handle.stack) {
      const src = layer.regexp && layer.regexp.source;
      const mount = src && src !== '^\\/?(?=\\/|$)' ? src.replace(/^\^\\\//, '/').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/') : '';
      out.push(...listRoutes(layer.handle.stack, prefix + mount));
    }
  }
  return out;
}

// Open on purpose: health, login, unsubscribe (signed link), static pages.
const PUBLIC_OK = new Set(['GET /health', 'GET /sw.js', 'GET /vendor/:file', 'POST /api/auth/request', 'POST /api/auth/code', 'GET /entrar', 'POST /entrar',
  'POST /api/auth/logout', 'GET /unsubscribe', 'POST /unsubscribe', 'GET /api/index', 'GET /api/deals/headlines', 'GET /api/boost']);

test('public mode: every write without a session is 401, internal routes 403, and the Tailscale header is ignored', async (t) => {
  const { app, call, db } = await startApp(t, { publicMode: true, users: [{ name: 'Ana', login: 'a@x' }] });
  const routes = listRoutes(app._router.stack);
  assert.ok(routes.length > 25, `found ${routes.length} routes`);
  const fill = (p) => p.replace(':ean', '5000112637922').replace(':chain', 'Pingo%20Doce').replace(':id', '1').replace(':channel', 'weekly').replace(':file', 'x.js');
  const checked = [];
  for (const r of routes) {
    const key = `${r.method} ${r.path}`;
    if (PUBLIC_OK.has(key)) continue;
    const res = await call(r.method, fill(r.path), { body: r.method === 'GET' ? undefined : {}, headers: { 'Tailscale-User-Login': 'a@x' } });
    const expected = r.path.startsWith('/api/internal') ? 403 : 401;
    if (r.method === 'GET' && !r.path.startsWith('/api')) continue; // static pages
    // GET /api/users and POST /api/me don't exist in public mode: 401 from the user check is the answer
    assert.strictEqual(res.status, expected, `${key} answered ${res.status}`);
    checked.push(key);
  }
  assert.ok(checked.includes('POST /api/purchase') && checked.includes('POST /api/scan') && checked.includes('DELETE /api/purchase/:id'));
  assert.ok(checked.includes('GET /api/internal/pending'));
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM purchases').pluck().get(), 0);
});

test('Part 1 mode is unchanged: the Tailscale header identifies the user', async (t) => {
  const { get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  assert.strictEqual((await get('/api/me', { headers: { 'Tailscale-User-Login': 'a@x' } })).status, 200);
});
