// What the usual basket costs per chain, from online prices of today or yesterday (labelled "preços online").
// A chain is compared only if it has ≥ 80 % of the items; totals are compared on the items every compared chain has,
// so a chain missing an expensive item doesn't look cheaper than it is.
const { usualBasket } = require('./basket');
const { trackedChains } = require('./chain-links');

function basketCost(db, userId, { today, chains = trackedChains(), minShare = 0.8 } = {}) {
  const items = usualBasket(db, userId, { today });
  const yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
  const latest = db.prepare(`SELECT price_cents, promo FROM online_prices WHERE ean = ? AND chain = ? AND day >= ? AND day <= ?
    ORDER BY day DESC LIMIT 1`);
  const perChain = chains.map((chain) => {
    const prices = {};
    const missing = [];
    for (const i of items) {
      const p = latest.get(i.ean, chain, yesterday, today);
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
    source: 'online',
  };
}

module.exports = { basketCost };
