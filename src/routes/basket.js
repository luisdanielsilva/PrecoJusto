const express = require('express');
const { usualBasket, basketSpend, basketTargets, basketTotals } = require('../basket');
const { basketCost } = require('../basket-cost');
const { basketHere } = require('../basket-here');
const { todayLisbon } = require('../../public/js/format.mjs');

function basketRoutes(db) {
  const r = express.Router();
  // Your top 20, each with its target price (the cheapest ever found) against your most recent price.
  r.get('/basket', (req, res) => {
    const items = basketTargets(db, req.user.id, usualBasket(db, req.user.id, { today: todayLisbon() }));
    res.json({ items, spend: basketSpend(items), totals: basketTotals(items) });
  });
  r.get('/basket/here', (req, res) => {
    const chain = String(req.query.chain || '').slice(0, 40);
    if (!chain) return res.status(400).json({ error: 'chain required' });
    res.json(basketHere(db, req.user.id, chain, { today: todayLisbon() }));
  });
  // Contributors and the household also get community prices (and the chains only they cover); others online only.
  r.get('/basket/cost', (req, res) => {
    const { accessLevel, FULL } = require('../access');
    const community = FULL.has(accessLevel(db, req.user));
    res.json(basketCost(db, req.user.id, { today: todayLisbon(), community }));
  });
  return r;
}

module.exports = { basketRoutes };
