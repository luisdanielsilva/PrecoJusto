// The app must work unchanged behind nginx at /precojusto/ (prefix stripped by the proxy).
const { test } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');

test('every page, script, style, icon and API path the shell uses is relative', () => {
  const pub = path.join(__dirname, '..', 'public');
  const files = ['index.html', 'manifest.webmanifest', ...fs.readdirSync(path.join(pub, 'js')).filter((f) => f.endsWith('.mjs')).map((f) => `js/${f}`),
    ...fs.readdirSync(path.join(pub, 'js', 'views')).map((f) => `js/views/${f}`), 'test/scan.html'];
  for (const f of files) {
    const text = fs.readFileSync(path.join(pub, f), 'utf8');
    assert.doesNotMatch(text, /(?:src|href)="\/(?!\/)|fetch\('\/|url\(\/|"start_url": "\//, `${f} has an absolute path`);
  }
});

test('through a prefix-stripping proxy the shell, the service worker and the API all answer', async (t) => {
  const { base } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const target = new URL(base);
  const proxy = http.createServer((req, res) => {
    if (!req.url.startsWith('/precojusto/')) { res.writeHead(404); res.end(); return; }
    const up = http.request({ host: target.hostname, port: target.port, path: req.url.slice('/precojusto'.length), method: req.method,
      headers: { ...req.headers, 'x-forwarded-for': '203.0.113.9' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(up);
  }).listen(0, '127.0.0.1');
  t.after(() => proxy.close());
  await new Promise((r) => proxy.once('listening', r));
  const p = `http://127.0.0.1:${proxy.address().port}/precojusto/`;
  assert.match(await (await fetch(p)).text(), /<title>Preços<\/title>/);
  assert.strictEqual((await fetch(`${p}sw.js`)).status, 200);
  assert.strictEqual((await fetch(`${p}js/main.mjs`)).status, 200);
  assert.strictEqual((await fetch(`${p}api/me`, { headers: { 'Tailscale-User-Login': 'a@x' } })).status, 200);
  // the internal endpoints refuse anything that came through the proxy
  assert.strictEqual((await fetch(`${p}api/internal/pending`, { headers: { 'X-Internal-Token': 'test-internal-token' } })).status, 403);
});
