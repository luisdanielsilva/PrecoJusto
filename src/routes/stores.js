const express = require('express');

function storeRoutes(db) {
  const r = express.Router();
  // Every known store, by chain then name ("other" last). The phone works out the nearest one itself.
  r.get('/stores', (req, res) => {
    const stores = db.prepare(`
      SELECT id, chain, name, city, lat, lon, address FROM stores
      ORDER BY chain = 'other', chain, name`).all();
    res.json({ attribution: '© OpenStreetMap contributors', stores });
  });
  return r;
}

module.exports = { storeRoutes };
