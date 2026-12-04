// What the usual basket costs per chain, from online prices of today or yesterday (labelled "preços online").
// A chain is compared only if it has ≥ 80 % of the items; totals are compared on the items every compared chain has,
// so a chain missing an expensive item doesn't look cheaper than it is.
const { usualBasket } = require('./basket');
const { trackedChains } = require('./chain-links');
const { median } = require('../public/js/stats.mjs');

// Community price for an item at a chain: median of verified paid prices in the last 14 days (shelf and receipts).
function communityPrice(db, ean, chain, today) {
  const since = new Date(new Date(`${today}T12:00:00Z`).getTime() - 14 * 86400000).toISOString().slice(0, 10);
  const v = db.prepare(`SELECT p.price_cents FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.ean = ? AND s.chain = ? AND p.status = 'verified' AND p.deleted_at IS NULL AND p.day BETWEEN ? AND ?`).pluck().all(ean, chain, since, today);
  return v.length ? { price_cents: median(v), promo: 0, source: 'community', n: v.length } : null;
}

// Chains that have community prices for any item (Lidl, Aldi, Mercadona… have no online prices).
function communityChains(db, eans, today) {
  if (!eans.length) return [];
  const since = new Date(new Date(`${today}T12:00:00Z`).getTime() - 14 * 86400000).toISOString().slice(0, 10);
  return db.prepare(`SELECT DISTINCT s.chain FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND p.day >= ? AND s.chain != 'other' AND p.ean IN (${eans.map(() => '?').join(',')})`)
    .pluck().all(since, ...eans);
}

// community: true (#90) also uses verified community prices (preferred over online), and adds chains that only have those.
function basketCost(db, userId, { today, chains, minShare = 0.8, community = false } = {}) {
  const items = usualBasket(db, userId, { today });
  if (!chains) chains = community ? [...new Set([...trackedChains(), ...communityChains(db, items.map((i) => i.ean), today)])] : trackedChains();
  const yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
  const latest = db.prepare(`SELECT price_cents, promo FROM online_prices WHERE ean = ? AND chain = ? AND day >= ? AND day <= ?
    ORDER BY day DESC LIMIT 1`);
  const perChain = chains.map((chain) => {
    const prices = {};
    const missing = [];
    for (const i of items) {
      const c = community ? communityPrice(db, i.ean, chain, today) : null;
      const o = c ? null : latest.get(i.ean, chain, yesterday, today);
      const p = c || (o && { ...o, source: 'online' });
      if (p) prices[i.ean] = p; else missing.push({ ean: i.ean, name: i.name });
    }
    const priced = Object.keys(prices).length;
    return { chain, prices, missing, priced, share: items.length ? priced / items.length : 0 };
  });
  const compared = perChain.filter((c) => items.length && c.share >= minShare);
  const common = items.filter((i) => compared.every((c) => c.prices[i.ean]));
  const result = perChain.map((c) => ({
    chain: c.chain,
    priced: c.priced,
    missing: c.missing,
    total_cents: Object.values(c.prices).reduce((s, p) => s + p.price_cents, 0),
    comparable: compared.includes(c),
    common_total_cents: compared.includes(c) ? common.reduce((s, i) => s + c.prices[i.ean].price_cents, 0) : null,
    promos: Object.values(c.prices).filter((p) => p.promo).length,
    sources: { online: Object.values(c.prices).filter((p) => p.source === 'online').length, community: Object.values(c.prices).filter((p) => p.source === 'community').length },
  }));
  const ranked = result.filter((r) => r.comparable && common.length).sort((a, b) => a.common_total_cents - b.common_total_cents);
  const perItem = common.map((i) => ({
    ean: i.ean, name: i.name, quantity: i.quantity,
    prices: Object.fromEntries(compared.map((c) => [c.chain, c.prices[i.ean].price_cents])),
  }));
  return {
    items: items.length,
    common_items: common.length,
    per_item: perItem,
    chains: result,
    cheapest: ranked.length >= 2 ? { chain: ranked[0].chain, saves_cents: ranked[1].common_total_cents - ranked[0].common_total_cents, vs: ranked[1].chain } : null,
    source: community ? 'mixed' : 'online',
  };
}

module.exports = { basketCost };
