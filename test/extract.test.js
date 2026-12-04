const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { extractPrice, isBlocked } = require('../src/tracker/extract');

const page = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', 'pages', f), 'utf8');

test('Pingo Doce: price, name, brand and pid from data-gtm-info (real page, trimmed)', () => {
  const p = extractPrice(page('pingodoce-product.html'), 'Pingo Doce');
  assert.deepStrictEqual(p, { price_cents: 55, old_price_cents: null, promo_until: null, name: 'Gasosa Zero', brand: 'Pingo Doce', pid: '1008369', source: 'gtm-info' });
});

test("Continente's Cloudflare challenge is recognised as a block, never parsed as a page", () => {
  const html = page('continente-challenge.html');
  assert.strictEqual(isBlocked(403, html), true);
  assert.strictEqual(isBlocked(200, html), true);
  assert.strictEqual(isBlocked(200, page('pingodoce-product.html')), false);
  assert.strictEqual(isBlocked(429, ''), true);
});

test('Pingo Doce promotion: old price from the struck-through price, end date from "Promoção até 07/12" (real page)', () => {
  const p = extractPrice(page('pingodoce-promo.html'), 'Pingo Doce', { today: new Date('2026-12-04T10:00:00Z') });
  assert.strictEqual(p.price_cents, 229);
  assert.strictEqual(p.old_price_cents, 299);
  assert.strictEqual(p.promo_until, '2026-12-07');
  assert.strictEqual(p.pid, '1005075');
  assert.strictEqual(p.brand, 'Pedras Salgadas');
});

test('a promotion on a recommended product further down the page is not taken for this product', () => {
  const html = page('pingodoce-product.html').replace('</section>',
    '<div class="prices"><span class="sales"><span class="value" content="1.00"></span></span><span class="strike-through list"> <span class="value" content="9.99"></span></span></div></section>');
  assert.strictEqual(extractPrice(html, 'Pingo Doce').old_price_cents, null);
});

test('promotion end dates across the new year', async () => {
  const { promoUntil } = require('../src/tracker/extract');
  assert.strictEqual(promoUntil('Promo&ccedil;&atilde;o at&eacute; 05/01', new Date('2026-12-20T00:00:00Z')), '2027-01-05');
  assert.strictEqual(promoUntil('Promoção até 31/12', new Date('2026-12-20T00:00:00Z')), '2026-12-31');
  assert.strictEqual(promoUntil('Promoção até 10/02/27'), '2027-02-10');
  assert.strictEqual(promoUntil('sem promoção'), null);
});

test('HTML entities in names are decoded (named and numeric)', () => {
  const p = extractPrice(page('pingodoce-promo.html'), 'Pingo Doce', { today: new Date('2026-12-04T10:00:00Z') });
  assert.strictEqual(p.name, 'Água com Gás Açaí Pack 4');
  const q = extractPrice('<div data-gtm-info="{&quot;items&quot;:[{&quot;item_id&quot;:&quot;1&quot;,&quot;price&quot;:1,&quot;item_name&quot;:&quot;P&amp;atilde;o &amp;#233; &amp;#xE7; &amp;Ccedil; &amp;ecirc; 10&amp;ordm;&quot;}]}"></div>', 'Pingo Doce');
  assert.strictEqual(q.name, 'Pão é ç Ç ê 10º');
});
