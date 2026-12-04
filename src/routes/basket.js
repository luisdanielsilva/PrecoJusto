const express = require('express');
const { usualBasket, setBasketItem, basketSpend } = require('../basket');

const basketJson = (items) => ({ items, spend: basketSpend(items) });
const { basketCost } = require('../basket-cost');
const { basketHere } = require('../basket-here');
const { todayLisbon } = require('../../public/js/format.mjs');

function basketRoutes(db) {
  const r = express.Router();
  r.get('/basket', (req, res) => res.json(basketJson(usualBasket(db, req.user.id, { today: todayLisbon() }))));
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
  // {action: 'add' | 'remove'}
  r.post('/basket/:ean', express.json(), (req, res) => {
    const action = req.body && req.body.action;
    if (!['add', 'remove'].includes(action)) return res.status(400).json({ error: 'bad_action' });
    if (!db.prepare('SELECT 1 FROM products WHERE ean = ?').get(req.params.ean)) return res.status(404).json({ error: 'not_found' });
    setBasketItem(db, req.user.id, req.params.ean, action);
    res.json(basketJson(usualBasket(db, req.user.id, { today: todayLisbon() })));
  });
  return r;
}

module.exports = { basketRoutes };
