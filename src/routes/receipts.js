const express = require('express');
const { readReceipt } = require('../receipts');
const { learnLine } = require('../line-map');
const { checkOutlier, runVerification } = require('../pool');

// The photo reader: Grok or Claude, whichever key is set (ai.js); null while off. Tests set app.locals.receiptClient.
function receiptRoutes(db, { clientFactory = () => require('../ai').photoReader() } = {}) {
  const r = express.Router();
  // The photo arrives, is read, and is gone: it is never written to disk.
  r.post('/receipt', express.raw({ type: ['image/jpeg'], limit: 8 * 1024 * 1024 }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 4 || req.body[0] !== 0xff || req.body[1] !== 0xd8) {
      return res.status(400).json({ error: 'not_an_image', message: 'Só aceitamos fotos tiradas na app (JPEG).' });
    }
    try {
      const result = await readReceipt(db, req.user.id, req.body, { client: req.app.locals.receiptClient || clientFactory() });
      res.status(result.ok ? 201 : 422).json(result);
    } catch (err) {
      res.status(502).json({ error: 'reader_failed', message: 'A leitura falhou. Tenta de novo daqui a pouco.' });
    }
  });
  // A shelf-label photo taken instead of scanning: the barcode and price read from it. Never stored here. While the
  // reader is off (no API key or cap), the answer says so and the phone uses the barcode it read itself.
  r.post('/label/read', express.raw({ type: ['image/jpeg'], limit: 8 * 1024 * 1024 }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 4 || req.body[0] !== 0xff || req.body[1] !== 0xd8) {
      return res.status(400).json({ error: 'not_an_image', message: 'Só aceitamos fotos tiradas na app (JPEG).' });
    }
    const { readLabelImage, labelReadingOn } = require('../label-read');
    if (!req.app.locals.receiptClient && !labelReadingOn()) return res.json({ ok: false, reader: 'off' });
    try {
      res.json(await readLabelImage(db, req.body, { client: req.app.locals.receiptClient || clientFactory(), userId: req.user.id }));
    } catch {
      res.status(502).json({ error: 'reader_failed', message: 'A leitura falhou. Tenta de novo daqui a pouco.' });
    }
  });
  r.get('/receipt/:id', (req, res) => {
    const rec = db.prepare('SELECT * FROM receipts WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!rec) return res.status(404).json({ error: 'not_found' });
    res.json({ receipt: rec, lines: db.prepare('SELECT * FROM receipt_lines WHERE receipt_id = ? ORDER BY position').all(rec.id) });
  });
  // Confirm a receipt: {store_id, day, lines: [{id, ean|null}]}. Confirmed lines become prices with proof "receipt"
  // (verified by #81), and each confirmation teaches the line map (#86). Lines with ean null are ignored.
  r.post('/receipt/:id/save', express.json(), (req, res) => {
    const rec = db.prepare("SELECT * FROM receipts WHERE id = ? AND user_id = ? AND status = 'review'").get(Number(req.params.id), req.user.id);
    if (!rec) return res.status(404).json({ error: 'not_found' });
    const b = req.body || {};
    if (!db.prepare('SELECT 1 FROM stores WHERE id = ?').get(b.store_id)) return res.status(400).json({ error: 'unknown_store', message: 'Escolhe a loja.' });
    const day = /^\d{4}-\d{2}-\d{2}$/.test(b.day || '') ? b.day : rec.day;
    if (!day) return res.status(400).json({ error: 'bad_day', message: 'Falta a data do talão.' });
    const chain = db.prepare('SELECT chain FROM stores WHERE id = ?').pluck().get(b.store_id);
    const lines = new Map(db.prepare('SELECT * FROM receipt_lines WHERE receipt_id = ?').all(rec.id).map((l) => [l.id, l]));
    const saved = [];
    db.transaction(() => {
      for (const c of Array.isArray(b.lines) ? b.lines : []) {
        const l = lines.get(Number(c.id));
        if (!l || !c.ean || l.price_cents <= 0) continue;
        if (!db.prepare('SELECT 1 FROM products WHERE ean = ?').get(c.ean)) continue;
        const each = l.quantity && l.quantity > 1 && Number.isInteger(l.quantity) ? Math.round(l.price_cents / l.quantity) : l.price_cents;
        const { lastInsertRowid } = db.prepare(`INSERT OR IGNORE INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof)
          VALUES (?, ?, ?, ?, ?, ?, 'receipt')`).run(`rcpt-${l.id}-line`, req.user.id, c.ean, b.store_id, each, day);
        if (!lastInsertRowid) continue;
        db.prepare('UPDATE receipt_lines SET ean = ?, purchase_id = ? WHERE id = ?').run(c.ean, lastInsertRowid, l.id);
        learnLine(db, chain || rec.chain, l.text, c.ean, req.user.id);
        saved.push(lastInsertRowid);
      }
      db.prepare("UPDATE receipts SET status = 'saved', store_id = ?, day = ?, chain = COALESCE(?, chain) WHERE id = ?").run(b.store_id, day, chain, rec.id);
    })();
    for (const id of saved) { checkOutlier(db, id); runVerification(db, id); }
    res.json({ saved: saved.length });
  });

  // Products to pick from for a receipt line (by name or barcode).
  r.get('/products/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ products: [] });
    const digits = q.replace(/\D/g, '');
    const rows = digits.length >= 8
      ? db.prepare('SELECT ean, name, brand, quantity FROM products WHERE ean = ?').all(digits)
      : db.prepare("SELECT ean, name, brand, quantity FROM products WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 10").all(`%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
    res.json({ products: rows });
  });

  return r;
}

module.exports = { receiptRoutes };
