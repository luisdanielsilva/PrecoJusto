const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('the shell, manifest, icons and service worker are served', async (t) => {
  const { get } = await startApp(t);
  const html = await (await get('/')).text();
  assert.match(html, /<html lang="pt-PT">/);
  assert.match(html, /rel="manifest" href="manifest.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon" href="icons\/icon-180.png"/);
  const manifest = await get('/manifest.webmanifest');
  assert.match(manifest.headers.get('content-type'), /manifest\+json/);
  const m = await manifest.json();
  assert.strictEqual(m.display, 'standalone');
  assert.strictEqual(m.name, 'Preços');
  for (const icon of ['icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png']) {
    const r = await get(`/${icon}`);
    assert.strictEqual(r.status, 200, icon);
    assert.match(r.headers.get('content-type'), /image\/png/);
  }
  const sw = await get('/sw.js');
  assert.strictEqual(sw.headers.get('cache-control'), 'no-cache');
  const body = await sw.text();
  assert.match(body, /const VERSION = "[0-9a-f]{12}";/);
  assert.doesNotMatch(body, /__VERSION__|__SHELL__/);
});

test('every file the service worker caches exists', async (t) => {
  const { get } = await startApp(t);
  const body = await (await get('/sw.js')).text();
  const urls = JSON.parse(/const SHELL = (\[.*\]);/.exec(body)[1]);
  for (const u of urls) assert.strictEqual((await get(`/${u.replace(/^\.\//, '')}`)).status, 200, u);
});

test('pt-PT formatting helpers', async () => {
  const { formatPrice, formatDay, todayLisbon } = await import('../public/js/format.mjs');
  assert.strictEqual(formatPrice(105).replace(/\s/g, ' '), '1,05 €');
  assert.strictEqual(formatPrice(1234567).replace(/\s/g, ' '), '12 345,67 €');
  assert.strictEqual(formatPrice(null), '');
  assert.strictEqual(formatDay('2026-12-03'), '03/12/26');
  assert.strictEqual(formatDay('bad'), '');
  assert.strictEqual(todayLisbon(new Date('2026-06-30T23:30:00Z')), '2026-07-01'); // summer time, UTC+1
  assert.strictEqual(todayLisbon(new Date('2026-12-31T23:30:00Z')), '2026-12-31'); // winter, UTC+0
});

test('privacy and terms pages are served in pt-PT, linked from Definições (Sobre), with the data credits', async (t) => {
  const { get } = await startApp(t);
  for (const page of ['privacidade.html', 'termos.html']) {
    const html = await (await get(`/${page}`)).text();
    assert.match(html, /<html lang="pt-PT">/);
    assert.match(html, /OpenStreetMap/);
  }
  const shell = await (await get('/')).text();
  assert.doesNotMatch(shell, /<footer>/, 'no footer under the app screens (owner, 2026-12-06)');
  const settings = await (await get('/js/views/settings.mjs')).text();
  assert.match(settings, /href="privacidade\.html"/);
  assert.match(settings, /contribuidores do OpenStreetMap/);
  assert.match(await (await get('/privacidade.html')).text(), /Nunca sai do telemóvel/);
});

test('the landing page is served (pt-PT, sign-up form, credits); health says when the site is public', async (t) => {
  const { get } = await startApp(t);
  const html = await (await get('/inicio.html')).text();
  assert.match(html, /<html lang="pt-PT">/);
  assert.match(html, /api\/auth\/request/);
  assert.match(html, /contribuidores do OpenStreetMap/);
  assert.strictEqual((await (await get('/health')).json()).public, false);
  const pub = await startApp(t, { publicMode: true });
  assert.strictEqual((await (await pub.get('/health')).json()).public, true);
});

test('the public teaser page only calls public endpoints (index, deal headlines) — no contributor data', async (t) => {
  const { get } = await startApp(t);
  const html = await (await get('/indice.html')).text();
  const calls = [...html.matchAll(/fetch\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(calls, ['api/boost', 'api/deals/headlines', 'api/index']);
  assert.doesNotMatch(html, /community|basket\/cost|\/product\//);
});

test('the service worker serves the cached app only for the app page: never for the landing page or the sign-in link', async (t) => {
  const vm = require('node:vm');
  const { get } = await startApp(t);
  const src = await (await get('/sw.js')).text();
  const handlers = {};
  const scope = 'https://example.org/precojusto/';
  const self = { addEventListener: (type, fn) => { handlers[type] = fn; }, location: { origin: 'https://example.org' }, registration: { scope } };
  vm.runInNewContext(src, { self, caches: { match: async () => 'shell' }, fetch: async () => 'network', URL, Promise, JSON, console });
  const navigate = (p) => {
    let responded = null;
    handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: scope + p }, respondWith: (r) => { responded = r; } });
    return responded;
  };
  assert.strictEqual(await navigate(''), 'shell', 'the app opens from the cache (offline)');
  assert.strictEqual(await navigate('index.html'), 'shell');
  for (const p of ['inicio.html', 'entrar?t=abc', 'indice.html', 'privacidade.html', 'termos.html']) {
    assert.strictEqual(navigate(p), null, `${p} goes to the network`);
  }
});
