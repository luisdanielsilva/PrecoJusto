const { test } = require('node:test');
const assert = require('node:assert');
const { extractPrice } = require('../src/tracker/extract');

const jsonLd = (obj) => `<html><head><script type="application/ld+json">${JSON.stringify(obj)}</script></head><body></body></html>`;

test('a page with only JSON-LD (Product → Offer) is read, and says so', () => {
  const p = extractPrice(jsonLd({ '@context': 'https://schema.org', '@type': 'Product', name: 'Leite Mimosa 1 L', sku: '123', gtin13: '5601234567892',
    brand: { '@type': 'Brand', name: 'Mimosa' }, offers: { '@type': 'Offer', price: '0.89', priceCurrency: 'EUR' } }), 'Pingo Doce');
  assert.deepStrictEqual(p, { price_cents: 89, old_price_cents: null, name: 'Leite Mimosa 1 L', brand: 'Mimosa', pid: '123', gtin: '5601234567892', source: 'json-ld' });
});

test('JSON-LD in a @graph, with an AggregateOffer, and a non-Product block first', () => {
  const html = `<script type="application/ld+json">{"@type":"BreadcrumbList"}</script>${jsonLd({ '@graph': [
    { '@type': 'Organization', name: 'X' }, { '@type': 'Product', name: 'Azeite', offers: { '@type': 'AggregateOffer', lowPrice: 5.49 } }] })}`;
  const p = extractPrice(html, 'Pingo Doce');
  assert.strictEqual(p.price_cents, 549);
  assert.strictEqual(p.source, 'json-ld');
});

test('a page with only meta tags is read (either attribute order)', () => {
  assert.strictEqual(extractPrice('<meta property="product:price:amount" content="1,99">', 'Pingo Doce').price_cents, 199);
  const p = extractPrice('<meta content="2.49" property="og:price:amount">', 'other');
  assert.deepStrictEqual([p.price_cents, p.source], [249, 'meta']);
});

test('a page with neither gives null (the tracker then counts a failure)', () => {
  assert.strictEqual(extractPrice('<html><body><h1>Produto</h1><p>1,99 €</p></body></html>', 'Pingo Doce'), null);
  assert.strictEqual(extractPrice(jsonLd({ '@type': 'Product', name: 'X', offers: { price: '0' } }), 'Pingo Doce'), null);
  assert.strictEqual(extractPrice('<script type="application/ld+json">{broken</script>', 'Pingo Doce'), null);
});

test('the chain-specific reader wins over the fallbacks', () => {
  const html = `<div data-gtm-info="{&quot;items&quot;:[{&quot;item_id&quot;:&quot;9&quot;,&quot;price&quot;:1.5}]}"></div>${jsonLd({ '@type': 'Product', offers: { price: 9.99 } })}`;
  const p = extractPrice(html, 'Pingo Doce');
  assert.deepStrictEqual([p.price_cents, p.source], [150, 'gtm-info']);
});
