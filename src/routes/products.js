// Scanning and reading products.
const express = require('express');
const { normalise } = require('../barcode');
const { needsLookup } = require('../off');
const path = require('node:path');
const { savePhoto, PHOTO_DIR, MAX_BYTES } = require('../photos');

// What the phone gets about a product: our own package photo shows where Open Food Facts has none, and who took it
// is never sent.
function productJson(p) {
  if (!p) return p;
  const { photo_path: photoPath, photo_by: _by, ...rest } = p;
  return { ...rest, photo: Boolean(photoPath), image_url: rest.image_url || (photoPath ? `api/product/${encodeURIComponent(p.ean)}/photo` : null) };
}

function productRoutes(db, events, { matcherEnabled = false, publicMode = false } = {}) {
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
    // Open Prices takes 15-20 s: start now, so "Preço online" is ready when the product page opens.
    if (req.app.locals.openPricesFetch || !req.app.locals.noOpenPrices) {
      require('../open-prices').prefetchOpenPrices(db, v.ean, { fetchImpl: req.app.locals.openPricesFetch || fetch });
    }
    res.status(created ? 201 : 200).json({ created, format: v.format, product: productJson(product) });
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
    res.json({ product: productJson(byEan.get(req.params.ean)) });
  });

  // "Produto errado?": undo a match, delete that chain's online prices for it, remember the product as wrong.
  r.post('/product/:ean/link/:chain/reject', (req, res) => {
    const link = db.prepare('SELECT * FROM chain_links WHERE ean = ? AND chain = ?').get(req.params.ean, req.params.chain);
    if (!link) return res.status(404).json({ error: 'not_found' });
    if (link.status !== 'matched' || !link.pid) return res.status(409).json({ error: 'not_matched', message: 'Não há produto associado para rejeitar.' });
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO link_rejections (ean, chain, pid, user_id) VALUES (?, ?, ?, ?)').run(link.ean, link.chain, link.pid, req.user.id);
      db.prepare('DELETE FROM online_prices WHERE ean = ? AND chain = ?').run(link.ean, link.chain);
      db.prepare(`UPDATE chain_links SET status = 'not_found', note = ?, pid = NULL, url = NULL, name = NULL, size = NULL,
        fail_count = 0, last_error = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE ean = ? AND chain = ?`)
        .run(`rejeitado por ${req.user.name} (era ${link.name || link.pid})`, link.ean, link.chain);
    })();
    res.json({ rejected: { chain: link.chain, pid: link.pid } });
  });

  // Only reads; never creates anything.
  r.get('/product/:ean', (req, res) => {
    const product = byEan.get(req.params.ean);
    if (!product) return res.status(404).json({ error: 'not_found' });
    // On the public site you see only your own purchases: other people's (who, where, when) are never sent.
    // Their prices reach you only as the community's weekly medians. The Part 1 household shares its purchases.
    const onlyMine = publicMode && req.user.via === 'session';
    const purchases = db.prepare(`
      SELECT p.id, p.price_cents, p.day, p.user_id, COALESCE(u.alias, u.name) AS user_name, p.store_id, s.name AS store_name, s.chain, s.city
      FROM purchases p JOIN users u ON u.id = p.user_id JOIN stores s ON s.id = p.store_id
      WHERE p.ean = ? AND p.deleted_at IS NULL AND (? = 0 OR p.user_id = ?)
      ORDER BY p.day DESC, p.created_at DESC, p.id DESC`).all(product.ean, onlyMine ? 1 : 0, req.user.id);
    const links = db.prepare(`
      SELECT l.chain, l.status, l.pid, l.url, l.name, l.size, l.note,
             (SELECT json_object('day', o.day, 'price_cents', o.price_cents, 'old_price_cents', o.old_price_cents, 'promo', o.promo)
                FROM online_prices o WHERE o.ean = l.ean AND o.chain = l.chain ORDER BY o.day DESC LIMIT 1) AS latest
      FROM chain_links l WHERE l.ean = ? ORDER BY l.chain`).all(product.ean)
      .map((l) => ({ ...l, latest: l.latest ? JSON.parse(l.latest) : null }));
    // Online price history (last 400 days) for the trend and the graph.
    const online = db.prepare(`SELECT chain, day, price_cents, promo FROM online_prices
      WHERE ean = ? AND day >= date('now', '-400 days') ORDER BY day`).all(product.ean);
    // #67: until the owner decides otherwise, the chains' online prices are not shown to logged-in strangers in
    // public mode (database right). The Part 1 household keeps them. ONLINE_PRICES_PUBLIC=1 lifts this.
    const hideOnline = publicMode && req.user.via === 'session' && process.env.ONLINE_PRICES_PUBLIC !== '1';
    if (hideOnline) {
      return res.json({ product: productJson(product), purchases, links: links.map(({ latest, ...l }) => ({ ...l, latest: null, url: null })), online: [], matcher_enabled: matcherEnabled, online_hidden: true });
    }
    res.json({ product: productJson(product), purchases, links, online, matcher_enabled: matcherEnabled });
  });

  // A photo of the package (in-app camera, JPEG; metadata stripped). Only for a product with no picture yet; the person
  // who took it can replace it.
  r.post('/product/:ean/photo', express.raw({ type: ['image/jpeg'], limit: MAX_BYTES }), (req, res) => {
    const product = byEan.get(req.params.ean);
    if (!product) return res.status(404).json({ error: 'not_found' });
    if (product.image_url) return res.status(409).json({ error: 'has_photo', message: 'Este produto já tem foto.' });
    if (product.photo_path && product.photo_by !== req.user.id) return res.status(409).json({ error: 'has_photo', message: 'Este produto já tem foto.' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'no_photo', message: 'Falta a foto.' });
    const dir = path.join(req.app.locals.photoDir || PHOTO_DIR, 'products');
    const saved = savePhoto(req.body, { dir });
    if (!saved.ok) return res.status(400).json({ error: 'bad_photo', message: saved.message });
    if (product.photo_path) { try { require('node:fs').unlinkSync(path.join(dir, path.basename(product.photo_path))); } catch { /* already gone */ } }
    db.prepare("UPDATE products SET photo_path = ?, photo_by = ?, photo_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE ean = ?").run(saved.file, req.user.id, product.ean);
    res.status(201).json({ product: productJson(byEan.get(product.ean)) });
  });
  r.get('/product/:ean/photo', (req, res) => {
    const product = byEan.get(req.params.ean);
    if (!product || !product.photo_path) return res.status(404).json({ error: 'not_found' });
    res.set('Cache-Control', 'private, max-age=86400').type('image/jpeg')
      .sendFile(path.join(req.app.locals.photoDir || PHOTO_DIR, 'products', path.basename(product.photo_path)));
  });

  // Prices from Open Prices (the open database of shop prices), by barcode.
  r.get('/product/:ean/open-prices', async (req, res) => {
    const { normalise } = require('../barcode');
    const v = normalise(req.params.ean);
    if (!v.ok) return res.status(400).json({ error: 'bad_code', message: v.message });
    const fetchImpl = req.app.locals.openPricesFetch || fetch;
    try {
      res.json(await require('../open-prices').openPrices(v.ean, { db, fetchImpl }));
    } catch {
      res.status(502).json({ error: 'open_prices_down', message: 'O Open Prices não respondeu. Tenta mais tarde.' });
    }
  });

  // Products like this one that YOU bought (same Open Food Facts group, or the same brand when there's no group),
  // with your latest price of each: the phone works out the price per kg / litre to compare packs and sizes.
  // Only your own purchases, never anyone else's.
  r.get('/product/:ean/similar', (req, res) => {
    const product = byEan.get(req.params.ean);
    if (!product) return res.status(404).json({ error: 'not_found' });
    const brandKey = (product.brand || '').trim().toLowerCase().split(/\s+/)[0] || null;
    if (!product.category_group && !brandKey) return res.json({ basis: null, items: [] });
    const items = db.prepare(`
      SELECT pr.ean, pr.name, pr.brand, pr.quantity, p.price_cents, p.day, s.name AS store_name
      FROM purchases p JOIN products pr ON pr.ean = p.ean JOIN stores s ON s.id = p.store_id
      WHERE p.user_id = ? AND p.deleted_at IS NULL AND p.ean <> ?
        AND (CASE WHEN ? IS NOT NULL THEN pr.category_group = ? ELSE lower(trim(pr.brand)) LIKE ? || '%' END)
        AND p.id = (SELECT p2.id FROM purchases p2 WHERE p2.ean = p.ean AND p2.user_id = p.user_id AND p2.deleted_at IS NULL
                    ORDER BY p2.day DESC, p2.created_at DESC, p2.id DESC LIMIT 1)
      ORDER BY p.day DESC LIMIT 20`).all(req.user.id, product.ean, product.category_group, product.category_group, brandKey);
    res.json({ basis: product.category_group ? 'category' : 'brand', group: product.category_group || product.brand, items });
  });

  return r;
}

module.exports = { productRoutes };
