// Reads a price from a chain's product page. No AI; plain HTML.
// HTML entities used in Portuguese text, plus numeric ones (&#233; &#xE9;).
const ENTITIES = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', nbsp: ' ', euro: '€', ordm: 'º', ordf: 'ª', deg: '°' };
for (const [l, base] of Object.entries({ a: 'a', e: 'e', i: 'i', o: 'o', u: 'u', c: 'c', n: 'n' })) {
  const marks = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', cedil: '\u0327', uml: '\u0308' };
  for (const [name, mark] of Object.entries(marks)) {
    ENTITIES[`${l}${name}`] = `${base}${mark}`.normalize('NFC');
    ENTITIES[`${l.toUpperCase()}${name}`] = `${base.toUpperCase()}${mark}`.normalize('NFC');
  }
}
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  }
  return Object.prototype.hasOwnProperty.call(ENTITIES, e) ? ENTITIES[e] : m;
});
const toCents = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

// A bot wall instead of the page (Cloudflare and friends). We never try to get past one.
function isBlocked(status, html = '') {
  if ([403, 429, 503].includes(status)) return true;
  return /<title>\s*(Just a moment|Attention Required|Access denied)/i.test(html) || /challenges\.cloudflare\.com|_cf_chl_opt/.test(html);
}

// The main product's block on a Pingo Doce page: from the <h1> to the first price block after it.
// Recommendation tiles further down have their own prices and promotions and must be ignored.
function pingoDoceMainBlock(html) {
  const h1 = html.indexOf('<h1');
  if (h1 < 0) return '';
  const prices = html.indexOf('<div class="prices">', h1);
  if (prices < 0) return html.slice(h1, h1 + 4000);
  const end = html.indexOf('</div> </div>', prices);
  return html.slice(h1, end > 0 ? end + 13 : prices + 2000);
}

// "Promoção até 07/12" → "2026-12-07" (the next such date from `today`).
function promoUntil(block, today = new Date()) {
  const m = /Promo(?:ç|&ccedil;)(?:ã|&atilde;)o at(?:é|&eacute;) (\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(block);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : today.getUTCFullYear();
  if (!m[3] && (month < today.getUTCMonth() + 1 - 6)) year += 1; // "até 05/01" seen in December
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Pingo Doce: price from data-gtm-info; old price and promotion end from the main product's own price block.
function fromPingoDoce(html, today) {
  const base = fromGtmInfo(html);
  if (!base) return null;
  const block = pingoDoceMainBlock(html);
  const old = /strike-through list"[^>]*>\s*<span class="value" content="([\d.]+)"/.exec(block);
  const oldCents = old ? toCents(old[1]) : null;
  return {
    ...base,
    old_price_cents: oldCents && oldCents > base.price_cents ? oldCents : base.old_price_cents,
    promo_until: oldCents && oldCents > base.price_cents ? promoUntil(block, today) : null,
  };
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
      return { price_cents: cents, old_price_cents: discount ? cents + discount : null, name: item.item_name ? decode(item.item_name) : null, brand: item.item_brand ? decode(item.item_brand) : null, pid: String(item.item_id || '') || null, source: 'gtm-info' };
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
function extractPrice(html, chain, { today } = {}) {
  const first = chain === 'Pingo Doce' ? (h) => fromPingoDoce(h, today) : chain === 'Continente' ? fromTileImpression : () => null;
  return first(html) || fromJsonLd(html) || fromMeta(html);
}

module.exports = { extractPrice, isBlocked, fromPingoDoce, promoUntil, fromGtmInfo, fromTileImpression, fromJsonLd, fromMeta };
