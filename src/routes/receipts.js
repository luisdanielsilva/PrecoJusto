const express = require('express');
const { readReceipt } = require('../receipts');

function receiptRoutes(db, { clientFactory = () => { const Anthropic = require('@anthropic-ai/sdk'); return new Anthropic(); } } = {}) {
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
  r.get('/receipt/:id', (req, res) => {
    const rec = db.prepare('SELECT * FROM receipts WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!rec) return res.status(404).json({ error: 'not_found' });
    res.json({ receipt: rec, lines: db.prepare('SELECT * FROM receipt_lines WHERE receipt_id = ? ORDER BY position').all(rec.id) });
  });
  return r;
}

module.exports = { receiptRoutes };
