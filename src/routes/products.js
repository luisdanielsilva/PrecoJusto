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

  // Name a product Open Food Facts doesn't know (or correct a name). Either user can do it.
  r.post('/product/:ean/name', express.json(), (req, res) => {
    if (!byEan.get(req.params.ean)) return res.status(404).json({ error: 'not_found' });
    const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
    const name = text(req.body && req.body.name, 1000);
    if (!name || name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: 'bad_name', message: 'O nome deve ter entre 2 e 120 caracteres.' });
    }
    db.prepare(`UPDATE products SET name = ?, name_source = 'user',
      brand = COALESCE(?, brand), quantity = COALESCE(?, quantity) WHERE ean = ?`)
      .run(name, text(req.body.brand, 60), text(req.body.quantity, 30), req.params.ean);
    res.json({ product: byEan.get(req.params.ean) });
  });

  // Only reads; never creates anything.
  r.get('/product/:ean', (req, res) => {
    const product = byEan.get(req.params.ean);
    if (!product) return res.status(404).json({ error: 'not_found' });
    const purchases = db.prepare(`
      SELECT p.id, p.price_cents, p.day, p.user_id, u.name AS user_name, p.store_id, s.name AS store_name, s.chain
      FROM purchases p JOIN users u ON u.id = p.user_id JOIN stores s ON s.id = p.store_id
      WHERE p.ean = ? AND p.deleted_at IS NULL
      ORDER BY p.day DESC, p.created_at DESC, p.id DESC`).all(product.ean);
    res.json({ product, purchases });
  });

  return r;
}

module.exports = { productRoutes };
