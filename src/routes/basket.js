const express = require('express');
const { usualBasket, setBasketItem } = require('../basket');
const { basketCost } = require('../basket-cost');
const { basketHere } = require('../basket-here');
const { todayLisbon } = require('../../public/js/format.mjs');

function basketRoutes(db) {
  const r = express.Router();
  r.get('/basket', (req, res) => res.json({ items: usualBasket(db, req.user.id, { today: todayLisbon() }) }));
  r.get('/basket/here', (req, res) => {
    const chain = String(req.query.chain || '').slice(0, 40);
    if (!chain) return res.status(400).json({ error: 'chain required' });
    res.json(basketHere(db, req.user.id, chain, { today: todayLisbon() }));
  });
  r.get('/basket/cost', (req, res) => res.json(basketCost(db, req.user.id, { today: todayLisbon() })));
  // {action: 'add' | 'remove'}
  r.post('/basket/:ean', express.json(), (req, res) => {
    const action = req.body && req.body.action;
    if (!['add', 'remove'].includes(action)) return res.status(400).json({ error: 'bad_action' });
    if (!db.prepare('SELECT 1 FROM products WHERE ean = ?').get(req.params.ean)) return res.status(404).json({ error: 'not_found' });
    setBasketItem(db, req.user.id, req.params.ean, action);
    res.json({ items: usualBasket(db, req.user.id, { today: todayLisbon() }) });
  });
  return r;
}

module.exports = { basketRoutes };
