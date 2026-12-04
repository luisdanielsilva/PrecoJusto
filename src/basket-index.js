// The Braga basket (#104): national-brand products (identical EAN everywhere) that at least 3 chains in Braga sell,
// judged from verified community prices of the last 60 days. Own brands are left out (they never match across chains).
const { DEFAULT_CITY } = require('./aggregates');

const OWN_BRANDS = /^(continente|pingo doce|lidl|aldi|mercadona|hacendado|auchan|intermarch[eé]|minipre[cç]o|dia|milbona|deluxe|bosque verde|polegar|é seguro|selecção|seleccao)\b/i;
const isOwnBrand = (brand, name) => OWN_BRANDS.test(String(brand || '').trim()) || /\b(marca própria|marca branca)\b/i.test(String(name || ''));

function proposeBasket(db, { city = DEFAULT_CITY, minChains = 3, days = 60, maxItems = 25 } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows = db.prepare(`
    SELECT p.ean, pr.name, pr.brand, COUNT(DISTINCT s.chain) AS chains, COUNT(*) AS prices
    FROM purchases p JOIN stores s ON s.id = p.store_id JOIN products pr ON pr.ean = p.ean
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND p.day >= ? AND COALESCE(s.city, ?) = ? AND s.chain != 'other'
    GROUP BY p.ean HAVING chains >= ? ORDER BY chains DESC, prices DESC`).all(since, DEFAULT_CITY, city, minChains);
  const { ownBrandChain } = require('./brands');
  const items = rows.filter((r) => !isOwnBrand(r.brand, r.name) && !ownBrandChain(db, r.ean)).slice(0, maxItems);
  return { city, items: items.map((r) => ({ ean: r.ean, qty: 1, name: r.name, brand: r.brand, chains: r.chains })) };
}

function saveProposal(db, proposal, name = `Cabaz ${proposal.city}`) {
  return db.prepare("INSERT INTO baskets (city, name, items) VALUES (?, ?, ?)")
    .run(proposal.city, name, JSON.stringify(proposal.items.map(({ ean, qty }) => ({ ean, qty })))).lastInsertRowid;
}

function approveBasket(db, id) {
  const b = db.prepare('SELECT * FROM baskets WHERE id = ?').get(id);
  if (!b) return false;
  db.transaction(() => {
    db.prepare("UPDATE baskets SET status = 'retired' WHERE city = ? AND status = 'approved'").run(b.city);
    db.prepare("UPDATE baskets SET status = 'approved', approved_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(id);
  })();
  return true;
}

module.exports = { proposeBasket, saveProposal, approveBasket, isOwnBrand };

// ---- monthly index (#105) ----
const { median } = require('../public/js/stats.mjs');

// Cost of the approved basket per chain for one month ('YYYY-MM'): Σ qty × that month's median verified price.
// A chain missing items that month is returned with `complete: false` and the missing items — never hidden or filled in.
function monthIndex(db, basket, month) {
  const items = JSON.parse(basket.items);
  const rows = db.prepare(`
    SELECT s.chain, p.ean, p.price_cents FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND substr(p.day, 1, 7) = ? AND COALESCE(s.city, ?) = ? AND s.chain != 'other'
      AND p.ean IN (${items.map(() => '?').join(',') || "''"})`).all(month, DEFAULT_CITY, basket.city, ...items.map((i) => i.ean));
  const chains = new Map();
  for (const r of rows) {
    if (!chains.has(r.chain)) chains.set(r.chain, new Map());
    const m = chains.get(r.chain);
    if (!m.has(r.ean)) m.set(r.ean, []);
    m.get(r.ean).push(r.price_cents);
  }
  return [...chains].map(([chain, byEan]) => {
    const missing = items.filter((i) => !byEan.has(i.ean)).map((i) => i.ean);
    const cost = items.reduce((s, i) => s + (byEan.has(i.ean) ? median(byEan.get(i.ean)) * i.qty : 0), 0);
    return { chain, month, cost_cents: cost, complete: missing.length === 0, missing, items: items.length };
  }).sort((a, b) => (b.complete - a.complete) || a.cost_cents - b.cost_cents);
}

const prevMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };

function basketIndex(db, { city = DEFAULT_CITY, month = new Date().toISOString().slice(0, 7) } = {}) {
  const basket = db.prepare("SELECT * FROM baskets WHERE city = ? AND status = 'approved'").get(city);
  if (!basket) return null;
  const now = monthIndex(db, basket, month);
  const before = new Map(monthIndex(db, basket, prevMonth(month)).map((c) => [c.chain, c]));
  return {
    city, month, basket: { id: basket.id, name: basket.name, items: JSON.parse(basket.items).length },
    chains: now.map((c) => {
      const b = before.get(c.chain);
      const change = b && b.complete && c.complete ? Math.round(((c.cost_cents - b.cost_cents) / b.cost_cents) * 1000) / 10 : null;
      return { ...c, change_pct: change };
    }),
  };
}

// Public view of the index: per chain, cost, change, and the contents with each item's median (community prices only).
function publicIndex(db, opts = {}) {
  const idx = basketIndex(db, opts);
  if (!idx) return null;
  const basket = db.prepare('SELECT * FROM baskets WHERE id = ?').get(idx.basket.id);
  const items = JSON.parse(basket.items);
  const names = new Map(db.prepare(`SELECT ean, name, quantity FROM products WHERE ean IN (${items.map(() => '?').join(',')})`).all(...items.map((i) => i.ean)).map((p) => [p.ean, p]));
  const medians = db.prepare(`SELECT s.chain, p.ean, p.price_cents FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND substr(p.day, 1, 7) = ? AND COALESCE(s.city, ?) = ?`).all(idx.month, DEFAULT_CITY, idx.city);
  const per = new Map();
  for (const m of medians) { const k = `${m.chain}|${m.ean}`; if (!per.has(k)) per.set(k, []); per.get(k).push(m.price_cents); }
  return { ...idx, chains: idx.chains.map((c) => ({ ...c, contents: items.map((i) => {
    const v = per.get(`${c.chain}|${i.ean}`);
    return { ean: i.ean, qty: i.qty, name: names.get(i.ean)?.name || i.ean, quantity: names.get(i.ean)?.quantity || null, median_cents: v ? median(v) : null };
  }) })) };
}
module.exports.publicIndex = publicIndex;
module.exports.monthIndex = monthIndex;
module.exports.basketIndex = basketIndex;
module.exports.prevMonth = prevMonth;
