const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { extractPrice, isBlocked } = require('../src/tracker/extract');

const page = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', 'pages', f), 'utf8');

test('Pingo Doce: price, name, brand and pid from data-gtm-info (real page, trimmed)', () => {
  const p = extractPrice(page('pingodoce-product.html'), 'Pingo Doce');
  assert.deepStrictEqual(p, { price_cents: 55, old_price_cents: null, name: 'Gasosa Zero', brand: 'Pingo Doce', pid: '1008369', source: 'gtm-info' });
});

test("Continente's Cloudflare challenge is recognised as a block, never parsed as a page", () => {
  const html = page('continente-challenge.html');
  assert.strictEqual(isBlocked(403, html), true);
  assert.strictEqual(isBlocked(200, html), true);
  assert.strictEqual(isBlocked(200, page('pingodoce-product.html')), false);
  assert.strictEqual(isBlocked(429, ''), true);
});
