// Reads a price from a chain's product page. No AI; plain HTML.
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&aacute;/g, 'á').replace(/&Aacute;/g, 'Á').replace(/&eacute;/g, 'é').replace(/&atilde;/g, 'ã').replace(/&ccedil;/g, 'ç')
  .replace(/&amp;/g, '&');
const toCents = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

// A bot wall instead of the page (Cloudflare and friends). We never try to get past one.
function isBlocked(status, html = '') {
  if ([403, 429, 503].includes(status)) return true;
  return /<title>\s*(Just a moment|Attention Required|Access denied)/i.test(html) || /challenges\.cloudflare\.com|_cf_chl_opt/.test(html);
}

// Pingo Doce: data-gtm-info on the product page.
function fromGtmInfo(html) {
  for (const m of html.matchAll(/data-gtm-info="([^"]*)"/g)) {
    try {
      const j = JSON.parse(decode(m[1]));
      const item = j.items && j.items[0];
      if (!item || !item.price) continue;
      const cents = toCents(item.price);
      const discount = toCents(item.discount);
      return { price_cents: cents, old_price_cents: discount ? cents + discount : null, name: item.item_name || null, brand: item.item_brand || null, pid: String(item.item_id || '') || null, source: 'gtm-info' };
    } catch { /* next */ }
  }
  return null;
}

// Continente: data-product-tile-impression (only reachable if they ever allow it; see #24).
function fromTileImpression(html) {
  const m = /data-product-tile-impression="([^"]*)"/.exec(html);
  if (!m) return null;
  try {
    const j = JSON.parse(decode(m[1]));
    const cents = toCents(j.price);
    return cents ? { price_cents: cents, old_price_cents: null, name: j.name || null, brand: j.brand || null, pid: j.id ? String(j.id) : null, source: 'tile-impression' } : null;
  } catch { return null; }
}

function fromJsonLd(html) {
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(m[1]);
      for (const node of [].concat(data['@graph'] || data)) {
        if (!node || !/Product/.test(node['@type'])) continue;
        const offer = [].concat(node.offers || [])[0];
        const cents = offer && toCents(offer.price ?? offer.lowPrice);
        if (cents) return { price_cents: cents, old_price_cents: null, name: node.name || null, brand: (node.brand && (node.brand.name || node.brand)) || null, pid: node.sku ? String(node.sku) : null, gtin: node.gtin13 || node.gtin || null, source: 'json-ld' };
      }
    } catch { /* next */ }
  }
  return null;
}

function fromMeta(html) {
  const m = /<meta[^>]+(?:property|name)="(?:product:price:amount|og:price:amount)"[^>]+content="([^"]+)"/.exec(html)
    || /<meta[^>]+content="([^"]+)"[^>]+(?:property|name)="(?:product:price:amount|og:price:amount)"/.exec(html);
  const cents = m && toCents(m[1]);
  return cents ? { price_cents: cents, old_price_cents: null, name: null, brand: null, pid: null, source: 'meta' } : null;
}

// Chain-specific reader first, then the standard places.
function extractPrice(html, chain) {
  const first = chain === 'Pingo Doce' ? fromGtmInfo : chain === 'Continente' ? fromTileImpression : () => null;
  return first(html) || fromJsonLd(html) || fromMeta(html);
}

module.exports = { extractPrice, isBlocked, fromGtmInfo, fromTileImpression, fromJsonLd, fromMeta };
