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
  const items = rows.filter((r) => !isOwnBrand(r.brand, r.name)).slice(0, maxItems);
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
