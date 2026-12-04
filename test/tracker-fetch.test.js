const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { fetchPrice, chainForUrl } = require('../src/tracker/fetch');

const page = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', 'pages', f), 'utf8');
const answer = (status, body) => async () => ({ status, ok: status < 400, text: async () => body });
const PD = 'https://www.pingodoce.pt/home/produtos/x/gasosa-zero-pingo-doce-1008369.html';

test('chain from the URL', () => {
  assert.strictEqual(chainForUrl(PD), 'Pingo Doce');
  assert.strictEqual(chainForUrl('https://www.continente.pt/produto/x.html'), 'Continente');
  assert.strictEqual(chainForUrl('https://evil.example/pingodoce.pt'), null);
  assert.strictEqual(chainForUrl('nope'), null);
});

test('Continente is never requested', async () => {
  let called = false;
  const r = await fetchPrice('https://www.continente.pt/produto/x.html', { fetchImpl: async () => { called = true; } });
  assert.strictEqual(called, false);
  assert.strictEqual(r.skipped, true);
});

test('a normal page gives the price; a bot wall, an HTTP error, a page without price and a timeout are failures', async () => {
  assert.strictEqual((await fetchPrice(PD, { fetchImpl: answer(200, page('pingodoce-product.html')) })).price.price_cents, 55);
  const walled = await fetchPrice(PD, { fetchImpl: answer(403, page('continente-challenge.html')) });
  assert.strictEqual(walled.blocked, true);
  assert.match((await fetchPrice(PD, { fetchImpl: answer(500, 'oops') })).error, /HTTP 500/);
  assert.match((await fetchPrice(PD, { fetchImpl: answer(200, '<html>nothing</html>') })).error, /no price/);
  const hang = (url, init) => new Promise((resolve, reject) => {
    const keep = setTimeout(() => {}, 5000);
    init.signal.addEventListener('abort', () => { clearTimeout(keep); reject(init.signal.reason); });
  });
  assert.strictEqual((await fetchPrice(PD, { fetchImpl: hang, timeoutMs: 30 })).error, 'timeout');
});
