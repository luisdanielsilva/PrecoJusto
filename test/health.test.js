const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');
const pkg = require('../package.json');

test('GET /health answers ok with the package version', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const res = await fetch(`http://127.0.0.1:${server.address().port}/health`);
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.ok, true);
  assert.strictEqual(body.version, pkg.version);
  assert.ok(Math.abs(Date.parse(body.time) - Date.now()) < 5000, 'time is the server time');
});

test('unknown paths answer 404 as JSON', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const res = await fetch(`http://127.0.0.1:${server.address().port}/nope`);
  assert.strictEqual(res.status, 404);
  assert.deepStrictEqual(await res.json(), { error: 'not_found', message: 'Não encontrámos isto.' });
});

test('GET / serves the app shell in Portuguese', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const res = await fetch(`http://127.0.0.1:${server.address().port}/`);
  assert.strictEqual(res.status, 200);
  const html = await res.text();
  assert.match(html, /lang="pt-PT"/);
  assert.match(html, /<title>Preços<\/title>/);
  assert.match(html, /js\/main\.mjs/);
});
