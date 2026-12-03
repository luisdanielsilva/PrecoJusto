const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

async function get(t, url) {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  return fetch(`http://127.0.0.1:${server.address().port}${url}`);
}

test('the barcode library is served locally as JavaScript', async (t) => {
  const res = await get(t, '/vendor/zxing-browser.min.js');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  assert.match(await res.text(), /BrowserMultiFormatReader/);
});

test('unknown vendor files are 404, and paths cannot escape node_modules', async (t) => {
  assert.strictEqual((await get(t, '/vendor/nope.js')).status, 404);
  assert.strictEqual((await get(t, '/vendor/..%2Fpackage.json')).status, 404);
});

test('the scan test page is served', async (t) => {
  const res = await get(t, '/test/scan.html');
  assert.strictEqual(res.status, 200);
  assert.match(await res.text(), /Teste de leitura/);
});
