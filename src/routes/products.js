// Scanning and reading products.
const express = require('express');
const { normalise } = require('../barcode');
const { needsLookup } = require('../off');

function productRoutes(db, events) {
  const r = express.Router();
  const insert = db.prepare('INSERT OR IGNORE INTO products (ean) VALUES (?)');
  const byEan = db.prepare('SELECT * FROM products WHERE ean = ?');

  // Registers a scanned barcode. Safe to repeat: the product is created once.
  r.post('/scan', express.json(), (req, res) => {
    const code = req.body && req.body.code;
    const v = normalise(code);
    if (!v.ok) return res.status(400).json({ error: v.reason, message: v.message });
    const created = insert.run(v.ean).changes === 1;
    const product = byEan.get(v.ean);
    if (created) events.emit('product:created', product);
    if (needsLookup(product)) events.emit('product:lookup', v.ean);
    res.status(created ? 201 : 200).json({ created, format: v.format, product });
  });

  // Only reads; never creates anything.
  r.get('/product/:ean', (req, res) => {
    const product = byEan.get(req.params.ean);
    if (!product) return res.status(404).json({ error: 'not_found' });
    res.json({ product });
  });

  return r;
}

module.exports = { productRoutes };
