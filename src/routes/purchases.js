// Paid prices. Never overwritten; a repeated client_id (offline re-send) returns the purchase already saved.
const express = require('express');
const { parsePrice, MAX_CENTS } = require('../money');
const { todayLisbon } = require('../../public/js/format.mjs');

const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/;
const path = require('node:path');
const { savePhoto, PHOTO_DIR, MAX_BYTES } = require('../photos');
const { checkOutlier, runVerification } = require('../pool');

function validDay(day, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day && day >= '2020-01-01' && day <= today;
}

function purchaseRoutes(db, { publicMode = false } = {}) {
  const r = express.Router();
  const byClientId = db.prepare('SELECT * FROM purchases WHERE client_id = ?');
  const insert = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, prefill_accepted, in_store)
    VALUES (@client_id, @user_id, @ean, @store_id, @price_cents, @day, @prefill_accepted, @in_store)`);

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

    const prefill = b.prefill_accepted === true ? 1 : b.prefill_accepted === false ? 0 : null;
    const { lastInsertRowid } = insert.run({ client_id: b.client_id, user_id: req.user.id, ean: b.ean, store_id: b.store_id, price_cents: cents, day, prefill_accepted: prefill, in_store: b.in_store === true ? 1 : 0 });
    const check = checkOutlier(db, lastInsertRowid);
    runVerification(db, lastInsertRowid);
    req.app.locals.events?.emit('purchase:created', lastInsertRowid);
    const points = require('../points').savedPointFor(db, req.user.id, lastInsertRowid); // +1 for saving (0 past the limits)
    // "Pedido na loja" (#234): this price may answer an ask (+5) or, inside a store, bring one.
    const ask = require('../store-requests').onPrice(db, lastInsertRowid);
    res.status(201).json({ purchase: db.prepare('SELECT * FROM purchases WHERE id = ?').get(lastInsertRowid), flagged: check ? check.flagged : false, points,
      request_points: ask.points, request: ask.request });
    if (ask.request) {
      const { pushToUser, pushConfigured } = require('../push');
      const n = ask.request.items.length;
      if (pushConfigured()) {
        pushToUser(db, req.user.id, { title: 'Um pedido para ti', tag: 'pedido', url: './#/pedido',
          body: `Já que estás no ${ask.request.store}: vês o preço de ${n} ${n === 1 ? 'produto' : 'produtos'} antes de saíres? +${ask.request.points_each} pontos cada.` })
          .catch(() => {});
      }
    }
  });

  // The ask still open for you, if any.
  r.get('/requests/open', (req, res) => {
    res.json({ request: require('../store-requests').openRequest(db, req.user.id) });
  });

  // A shelf-label photo for your own purchase (in-app camera, JPEG). It makes the proof "label_photo".
  r.post('/purchase/:id/photo', express.raw({ type: ['image/jpeg'], limit: MAX_BYTES }), (req, res) => {
    const p = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'not_found' });
    if (p.user_id !== req.user.id) return res.status(403).json({ error: 'not_yours' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'not_an_image', message: 'Só aceitamos fotos tiradas na app (JPEG).' });
    const saved = savePhoto(req.body, { dir: req.app.locals.photoDir || PHOTO_DIR });
    if (!saved.ok) return res.status(400).json({ error: 'not_an_image', message: saved.message });
    // #122: the same photo (or a near copy) can't earn twice. It is kept, but counts as a typed price.
    const { photoHash, findDuplicate } = require('../photo-hash');
    const hash = photoHash(req.body);
    const dupeOf = findDuplicate(db, hash, p.id);
    db.prepare("UPDATE purchases SET proof = 'label_photo', photo_path = ?, photo_delete_after = ?, photo_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), photo_hash = ?, photo_dupe_of = ? WHERE id = ?")
      .run(saved.file, saved.deleteAfter, hash, dupeOf, p.id);
    // Pro scanners send their GPS fix with the photo (query: lat, lon, at) for the inside-the-store check (#120).
    const isPro = db.prepare('SELECT is_pro FROM users WHERE id = ?').pluck().get(req.user.id);
    const lat = Number(req.query.lat); const lon = Number(req.query.lon);
    if (isPro && Number.isFinite(lat) && Number.isFinite(lon) && /^\d{4}-\d{2}-\d{2}T/.test(req.query.at || '')) {
      db.prepare('UPDATE purchases SET gps_lat = ?, gps_lon = ?, gps_at = ? WHERE id = ?').run(lat, lon, String(req.query.at).slice(0, 25), p.id);
    }
    // Read already by "Fotografar etiqueta"? Then that read checks the price now: one AI read per label.
    require('../label-read').useEarlierRead(db, p.id, req.body);
    res.status(201).json({ photo: true, delete_after: saved.deleteAfter, duplicate: Boolean(dupeOf) });
  });

  // Only the person who took it can see it (reviewers come with #81).
  r.get('/purchase/:id/photo', (req, res) => {
    const p = db.prepare('SELECT user_id, photo_path FROM purchases WHERE id = ? AND deleted_at IS NULL').get(Number(req.params.id));
    if (!p || !p.photo_path) return res.status(404).json({ error: 'not_found' });
    if (p.user_id !== req.user.id) return res.status(403).json({ error: 'not_yours' });
    res.set('Cache-Control', 'private, no-store').type('image/jpeg').sendFile(path.join(req.app.locals.photoDir || PHOTO_DIR, path.basename(p.photo_path)));
  });

  // The last 50 purchases from everyone in the household, newest first.
  // On the public site, only your own purchases (grouped by day and shop on the phone): never anyone else's who,
  // where and when. The Part 1 household shares its list.
  r.get('/recent', (req, res) => {
    const onlyMine = publicMode && req.user.via === 'session';
    const purchases = db.prepare(`
      SELECT p.id, p.ean, p.price_cents, p.day, p.created_at, p.store_id, p.user_id,
             pr.name AS product_name, pr.quantity, s.name AS store_name, s.chain, s.address AS store_address, COALESCE(u.alias, u.name) AS user_name
      FROM purchases p
      JOIN products pr ON pr.ean = p.ean
      JOIN stores s ON s.id = p.store_id
      JOIN users u ON u.id = p.user_id
      WHERE p.deleted_at IS NULL AND (? = 0 OR p.user_id = ?)
      ORDER BY p.day DESC, p.created_at DESC, p.id DESC
      LIMIT ?`).all(onlyMine ? 1 : 0, req.user.id, onlyMine ? 500 : 50);
    res.json({ purchases, me: req.user.id });
  });

  // Delete your own purchase. Nothing is really removed: deleted_at is set, so a mistake can be undone in the database.
  r.delete('/purchase/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'not_found' });
    if (p.user_id !== req.user.id) return res.status(403).json({ error: 'not_yours', message: 'Só podes apagar as tuas compras.' });
    db.prepare("UPDATE purchases SET deleted_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(p.id);
    db.prepare('DELETE FROM points WHERE purchase_id = ?').run(p.id); // no point without a live, verified price
    res.json({ deleted: p.id });
  });

  return r;
}

module.exports = { purchaseRoutes, validDay };
