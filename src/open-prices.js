// Open Prices (prices.openfoodfacts.org): an open database of prices people record in shops, searchable by barcode
// (ODbL). Shown as "Preço online · Open Prices" on a product. Portuguese prices first; the latest per shop. Who
// recorded a price (the contributor's username) is never passed on.
const { chainFor } = require('./stores');
const { USER_AGENT } = require('./off');

const API = 'https://prices.openfoodfacts.org/api/v1/prices';
const CACHE_MS = 6 * 3600 * 1000;
const TIMEOUT_MS = 40000; // the service is slow: 15-20 s per barcode
const cache = new Map(); // ean → {at, result}: for calls without a database (tests)
const running = new Map(); // ean → the search in progress, shared by the scan and the product page

function toRows(json) {
  return (json.items || []).filter((i) => i && i.currency === 'EUR' && Number(i.price) > 0 && i.date).map((i) => {
    const loc = i.location || {};
    return {
      price_cents: Math.round(Number(i.price) * 100),
      day: String(i.date).slice(0, 10),
      promo: Boolean(i.price_is_discounted),
      store: loc.osm_name || loc.osm_brand || null,
      chain: chainFor({ brand: loc.osm_brand, name: loc.osm_name }) || 'other',
      city: loc.osm_address_city || null,
      country: loc.osm_address_country_code || null,
    };
  });
}

// The latest price at each shop, Portuguese shops first, newest first; at most `limit`.
function latestPerShop(rows, limit = 8) {
  const seen = new Map();
  for (const r of [...rows].sort((a, b) => b.day.localeCompare(a.day))) {
    const k = `${r.store}|${r.city}`;
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()].sort((a, b) => (a.country === 'PT' ? 0 : 1) - (b.country === 'PT' ? 0 : 1) || b.day.localeCompare(a.day)).slice(0, limit);
}

function readCache(db, ean, now) {
  if (!db) { const hit = cache.get(ean); return hit && now - hit.at < CACHE_MS ? hit.result : null; }
  const row = db.prepare('SELECT fetched_at, result_json FROM open_prices_cache WHERE ean = ?').get(ean);
  return row && now - row.fetched_at < CACHE_MS ? JSON.parse(row.result_json) : null;
}
function writeCache(db, ean, now, result) {
  if (!db) { cache.set(ean, { at: now, result }); return; }
  db.prepare(`INSERT INTO open_prices_cache (ean, fetched_at, result_json) VALUES (?, ?, ?)
    ON CONFLICT (ean) DO UPDATE SET fetched_at = excluded.fetched_at, result_json = excluded.result_json`).run(ean, now, JSON.stringify(result));
}

// The prices for a barcode: from the cache when fresh, else one search (shared with any already running).
async function openPrices(ean, { db = null, fetchImpl = fetch, now = Date.now() } = {}) {
  const hit = readCache(db, ean, now);
  if (hit) return hit;
  if (running.has(ean)) return running.get(ean);
  const search = (async () => {
    const url = `${API}?product_code=${encodeURIComponent(ean)}&order_by=-date&size=50`;
    const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Open Prices HTTP ${res.status}`);
    const rows = toRows(await res.json());
    const result = { source: 'Open Prices', total: rows.length, items: latestPerShop(rows), fetched_at: new Date(now).toISOString() };
    writeCache(db, ean, now, result);
    return result;
  })();
  running.set(ean, search);
  try { return await search; } finally { running.delete(ean); }
}

// Started when a product is scanned, so the answer is ready (or nearly) when its page opens. Never throws.
function prefetchOpenPrices(db, ean, opts = {}) {
  openPrices(ean, { db, ...opts }).catch(() => {});
}

module.exports = { openPrices, prefetchOpenPrices, toRows, latestPerShop, _cache: cache };
