// Test helpers: an app on a random port with a fresh temporary database.
// Tests never see a real API key (label reading would switch on and hold back boost cents, #121).
delete process.env.ANTHROPIC_API_KEY;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, migrate } = require('../src/db');
const { createApp } = require('../src/app');

async function startApp(t, { users = [], publicMode = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-app-'));
  const db = openDb(path.join(dir, 'app.db'));
  migrate(db);
  const insert = db.prepare('INSERT INTO users (name, tailscale_login) VALUES (?, ?)');
  for (const u of users) insert.run(u.name, u.login || null);
  // Open Food Facts is never called from tests unless a test asks for it.
  const app = createApp({ db, cookieSecret: 'test-secret', off: { enabled: false }, matcher: { enabled: false }, telegram: false, internalToken: 'test-internal-token', publicMode });
  app.locals.noOpenPrices = true; // no network in tests: a test sets app.locals.openPricesFetch to use it
  app.locals.photoDir = path.join(dir, 'photos');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = (method, url, { body, headers = {} } = {}) => fetch(base + url, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { db, base, app, events: app.locals.events, call, get: (u, o) => call('GET', u, o), post: (u, b, o = {}) => call('POST', u, { ...o, body: b }) };
}

module.exports = { startApp };
