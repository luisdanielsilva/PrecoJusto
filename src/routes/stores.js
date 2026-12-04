const express = require('express');

const DEFAULT_WINDOW_HOURS = 3;

function storeRoutes(db) {
  const r = express.Router();
  // Every known store ("other" last), plus this user's recent stores and the store to pre-select.
  // The phone works out the nearest store itself (#49): no position is ever sent here.
  r.get('/stores', (req, res) => {
    const stores = db.prepare(`
      SELECT id, chain, name, city, lat, lon, address FROM stores WHERE closed = 0
      ORDER BY chain = 'other', chain, name`).all();
    const recent = db.prepare(`
      SELECT store_id FROM purchases WHERE user_id = ? AND deleted_at IS NULL
      GROUP BY store_id ORDER BY MAX(created_at) DESC LIMIT 5`).pluck().all(req.user.id);
    const since = new Date(Date.now() - DEFAULT_WINDOW_HOURS * 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
    const last = db.prepare(`
      SELECT store_id FROM purchases WHERE user_id = ? AND deleted_at IS NULL AND created_at >= ?
      ORDER BY created_at DESC, id DESC LIMIT 1`).pluck().get(req.user.id, since);
    res.json({ attribution: '© OpenStreetMap contributors', stores, recent, default_store_id: last || null });
  });
  return r;
}

module.exports = { storeRoutes, DEFAULT_WINDOW_HOURS };
