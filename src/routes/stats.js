// Full price statistics (Contribuidores de topo and admins) and, for everyone, their points and where they stand.
const express = require('express');
const { accessLevel, requireStats, topStanding, STATS, TOP_SHARE } = require('../access');
const stats = require('../stats');
const { usualBasket } = require('../basket');
const { todayLisbon } = require('../../public/js/format.mjs');

function statsRoutes(db) {
  const r = express.Router();
  r.get('/stats/me', (req, res) => {
    const level = accessLevel(db, req.user);
    res.json({ level, stats: STATS.has(level), share: TOP_SHARE, ...topStanding(db, req.user.id) });
  });
  // Your own points (everyone): totals, where they came from, what is waiting, how to earn more, and your standing.
  r.get('/points', (req, res) => {
    const { pointsSummary } = require('../points');
    const level = accessLevel(db, req.user);
    res.json({ ...pointsSummary(db, req.user.id), level, standing: { stats: STATS.has(level), share: TOP_SHARE, ...topStanding(db, req.user.id) } });
  });
  const only = requireStats(db);
  r.get('/stats/overview', only, (req, res) => {
    const basket = new Set(usualBasket(db, req.user.id, { today: todayLisbon() }).map((i) => i.ean));
    res.json({
      stores: stats.storeIndex(db),
      basket_stores: basket.size ? stats.storeIndex(db, { eans: basket }) : [],
      basket_items: basket.size,
      categories: stats.categoryIndex(db),
      movers: stats.movers(db),
      trend: stats.trend(db),
      stale: stats.stale(db),
      city_baskets: stats.cityBaskets(db),
      city_min_people: stats.CITY_MIN_PEOPLE,
      thresholds: { store_min_prices: stats.STORE_MIN_PRICES, store_min_people: stats.STORE_MIN_PEOPLE },
    });
  });
  r.get('/stats/product/:ean', only, (req, res) => res.json(stats.productStats(db, req.params.ean)));
  return r;
}

module.exports = { statsRoutes };
