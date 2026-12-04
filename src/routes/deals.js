const express = require('express');
const { requireContributor } = require('../access');
const { parsePrice } = require('../money');
const { todayLisbon } = require('../../public/js/format.mjs');

const addDays = (d, n) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

function dealRoutes(db) {
  const r = express.Router();
  const onlyContributors = requireContributor(db);

  // Post a deal (contributors only): a real product and store, a price, an end date within 60 days.
  r.post('/deals', onlyContributors, express.json(), (req, res) => {
    const b = req.body || {};
    const today = todayLisbon();
    const bad = (error, message) => res.status(400).json({ error, message });
    if (!db.prepare('SELECT 1 FROM products WHERE ean = ?').get(b.ean)) return bad('unknown_product', 'Produto desconhecido: digitaliza-o primeiro.');
    if (!db.prepare('SELECT 1 FROM stores WHERE id = ?').get(b.store_id)) return bad('unknown_store', 'Escolhe a loja.');
    const p = b.price_cents !== undefined ? { ok: Number.isInteger(b.price_cents) && b.price_cents > 0 && b.price_cents <= 50000, cents: b.price_cents } : parsePrice(b.price);
    if (!p.ok) return bad('bad_price', p.message || 'Preço inválido.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.ends || '') || b.ends < today || b.ends > addDays(today, 60)) return bad('bad_ends', 'A promoção tem de acabar entre hoje e daqui a 60 dias.');
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 200) || null : null;
    const { lastInsertRowid } = db.prepare('INSERT INTO deals (ean, store_id, price_cents, ends, note, user_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(b.ean, b.store_id, p.cents, b.ends, note, req.user.id);
    res.status(201).json({ deal: { id: lastInsertRowid } });
  });

  // Active deals, full detail (contributors). Posters are shown by alias only.
  r.get('/deals', onlyContributors, (req, res) => {
    const rows = db.prepare(`
      SELECT d.id, d.ean, pr.name AS product, pr.quantity, s.chain, s.name AS store, d.price_cents, d.ends, d.note, d.created_at,
             COALESCE(u.alias, u.name) AS by,
             (SELECT COALESCE(SUM(value), 0) FROM deal_votes v WHERE v.deal_id = d.id) AS score,
             (SELECT value FROM deal_votes v WHERE v.deal_id = d.id AND v.user_id = ?) AS my_vote
      FROM deals d JOIN products pr ON pr.ean = d.ean JOIN stores s ON s.id = d.store_id JOIN users u ON u.id = d.user_id
      WHERE d.hidden = 0 AND d.ends >= ? ORDER BY score DESC, d.created_at DESC LIMIT 100`).all(req.user.id, todayLisbon());
    res.json({ deals: rows });
  });
  r.get('/profile', (req, res) => res.json(require('../impact').profile(db, req.user.id)));

  r.get('/missions', onlyContributors, (req, res) => {
    const { openMissions, MISSION_POINTS } = require('../missions');
    res.json({ points: MISSION_POINTS, missions: openMissions(db, { today: todayLisbon() }) });
  });

  // Vote: {value: 1 | -1 | 0} (0 removes the vote). One vote per person; votes on expired or hidden deals are refused.
  r.post('/deals/:id/vote', onlyContributors, express.json(), (req, res) => {
    const d = db.prepare('SELECT * FROM deals WHERE id = ? AND hidden = 0 AND ends >= ?').get(Number(req.params.id), todayLisbon());
    if (!d) return res.status(404).json({ error: 'not_found' });
    const v = req.body && req.body.value;
    if (![1, -1, 0].includes(v)) return res.status(400).json({ error: 'bad_vote' });
    if (v === 0) db.prepare('DELETE FROM deal_votes WHERE deal_id = ? AND user_id = ?').run(d.id, req.user.id);
    else db.prepare('INSERT INTO deal_votes (deal_id, user_id, value) VALUES (?, ?, ?) ON CONFLICT (deal_id, user_id) DO UPDATE SET value = excluded.value').run(d.id, req.user.id, v);
    res.json({ score: db.prepare('SELECT COALESCE(SUM(value), 0) FROM deal_votes WHERE deal_id = ?').pluck().get(d.id) });
  });
  return r;
}

// Public headlines (#107, #109): the best-voted active deals. Product, chain, price, end date — no person, no store id.
function dealHeadlines(db, { limit = 5 } = {}) {
  return db.prepare(`
    SELECT pr.name AS product, s.chain, d.price_cents, d.ends,
           (SELECT COALESCE(SUM(value), 0) FROM deal_votes v WHERE v.deal_id = d.id) AS score
    FROM deals d JOIN products pr ON pr.ean = d.ean JOIN stores s ON s.id = d.store_id
    WHERE d.hidden = 0 AND d.ends >= ? ORDER BY score DESC, d.created_at DESC LIMIT ?`).all(todayLisbon(), limit)
    .filter((d) => d.score >= 0);
}

module.exports = { dealRoutes, dealHeadlines };
