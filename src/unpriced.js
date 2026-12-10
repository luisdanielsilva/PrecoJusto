// Products nobody has priced are not kept (owner, 2026-12-10): a scan makes the product row (the price form, the
// Open Food Facts lookup and the package photo need it), and if no price is saved for it within a day it is deleted,
// with its pending chain links, its Open Prices cache and its package photo. A day, not minutes: a price saved
// offline reaches the server later, and it needs the product. Anything else that uses the product keeps it.
const fs = require('node:fs');
const path = require('node:path');
const { PHOTO_DIR } = require('./photos');

const iso = (d) => d.toISOString().replace(/\.\d+Z$/, 'Z');

function unpricedProducts(db, { now = new Date(), olderThanHours = 24 } = {}) {
  const before = iso(new Date(now.getTime() - olderThanHours * 3600e3));
  const none = (t, extra = '') => `NOT EXISTS (SELECT 1 FROM ${t} x WHERE x.ean = p.ean${extra})`;
  return db.prepare(`SELECT p.ean, p.photo_path FROM products p WHERE p.created_at <= ?
    AND ${['purchases', 'online_prices', 'usual_basket_overrides', 'receipt_lines', 'receipt_line_map', 'deals',
    'store_request_items', 'drop_log', 'link_rejections'].map((t) => none(t)).join(' AND ')}
    AND ${none('chain_links', " AND x.status = 'matched'")}
    ORDER BY p.created_at`).all(before);
}

function deleteUnpricedProducts(db, { now = new Date(), olderThanHours = 24, dir = PHOTO_DIR } = {}) {
  const rows = unpricedProducts(db, { now, olderThanHours });
  const del = ['chain_links', 'open_prices_cache', 'products'].map((t) => db.prepare(`DELETE FROM ${t} WHERE ean = ?`));
  db.transaction(() => { for (const r of rows) for (const s of del) s.run(r.ean); })();
  for (const r of rows) {
    if (!r.photo_path) continue;
    try { fs.unlinkSync(path.join(dir, 'products', path.basename(r.photo_path))); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  return { deleted: rows.length, eans: rows.map((r) => r.ean) };
}

module.exports = { unpricedProducts, deleteUnpricedProducts };
