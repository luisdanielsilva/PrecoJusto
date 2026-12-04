// Paid prices. Never overwritten; a repeated client_id (offline re-send) returns the purchase already saved.
const express = require('express');
const { parsePrice, MAX_CENTS } = require('../money');
const { todayLisbon } = require('../../public/js/format.mjs');

const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/;

function validDay(day, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day && day >= '2020-01-01' && day <= today;
}

function purchaseRoutes(db) {
  const r = express.Router();
  const byClientId = db.prepare('SELECT * FROM purchases WHERE client_id = ?');
  const insert = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day)
    VALUES (@client_id, @user_id, @ean, @store_id, @price_cents, @day)`);

  r.post('/purchase', express.json(), (req, res) => {
    const b = req.body || {};
    const bad = (error, message) => res.status(400).json({ error, message });

    if (typeof b.client_id !== 'string' || !CLIENT_ID.test(b.client_id)) return bad('bad_client_id', 'Pedido inválido.');
    const existing = byClientId.get(b.client_id);
    if (existing) {
      if (existing.user_id !== req.user.id) return res.status(409).json({ error: 'client_id_taken' });
      return res.status(200).json({ purchase: existing, duplicate: true });
    }

    let cents;
    if (b.price_cents !== undefined) cents = b.price_cents;
    else {
      const p = parsePrice(b.price);
      if (!p.ok) return bad('bad_price', p.message);
      cents = p.cents;
    }
    if (!Number.isInteger(cents) || cents <= 0 || cents > MAX_CENTS) return bad('bad_price', 'Preço inválido.');

    const today = todayLisbon();
    const day = b.day === undefined || b.day === null || b.day === '' ? today : b.day;
    if (!validDay(day, today)) return bad('bad_day', day > today ? 'A data não pode ser no futuro.' : 'Data inválida.');

    if (!db.prepare('SELECT 1 FROM products WHERE ean = ?').get(b.ean)) return bad('unknown_product', 'Produto desconhecido: digitaliza-o primeiro.');
    if (!db.prepare('SELECT 1 FROM stores WHERE id = ?').get(b.store_id)) return bad('unknown_store', 'Escolhe a loja.');

    const { lastInsertRowid } = insert.run({ client_id: b.client_id, user_id: req.user.id, ean: b.ean, store_id: b.store_id, price_cents: cents, day });
    res.status(201).json({ purchase: db.prepare('SELECT * FROM purchases WHERE id = ?').get(lastInsertRowid) });
  });

  return r;
}

module.exports = { purchaseRoutes, validDay };
