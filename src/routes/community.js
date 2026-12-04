const express = require('express');
const { weeklyMedians, DEFAULT_CITY } = require('../aggregates');
const { accessLevel, FULL } = require('../access');

function communityRoutes(db) {
  const r = express.Router();
  // Each chain's community price for a product: the latest weekly median of verified prices, plus the history.
  // Contributors (and the Part 1 household) see everything; others get only a teaser — nothing hidden is sent.
  r.get('/product/:ean/community', (req, res) => {
    const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    const weeks = weeklyMedians(db, { ean: req.params.ean, city: DEFAULT_CITY, since });
    const byChain = new Map();
    for (const w of weeks) { if (!byChain.has(w.chain)) byChain.set(w.chain, []); byChain.get(w.chain).push(w); }
    const level = accessLevel(db, req.user);
    if (!FULL.has(level)) {
      return res.json({ level, teaser: { chains: byChain.size, prices: weeks.reduce((s, w) => s + w.n, 0) },
        message: 'Guarda um preço verificado para veres os preços da comunidade em todas as lojas.' });
    }
    const { countViews, ownersOf } = require('../impact');
    if (weeks.length) countViews(db, ownersOf(db, req.params.ean), req.user.id);
    // For the graph: one line per chain and city (every city, so a different city's price shows apart).
    const series = new Map();
    for (const w of weeklyMedians(db, { ean: req.params.ean, since })) {
      const key = `${w.chain}|${w.city}`;
      if (!series.has(key)) series.set(key, { chain: w.chain, city: w.city, history: [] });
      series.get(key).history.push({ week: w.week, median_cents: w.median_cents, n: w.n });
    }
    res.json({ level, city: DEFAULT_CITY, chains: [...byChain].map(([chain, h]) => ({ chain, latest: h.at(-1), history: h }))
      .sort((a, b) => a.latest.median_cents - b.latest.median_cents), series: [...series.values()] });
  });
  return r;
}

module.exports = { communityRoutes };
