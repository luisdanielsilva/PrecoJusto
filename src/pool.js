// The shared price pool: outlier flags (#80) and verification (#81).
const { median } = require('../public/js/stats.mjs');

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

// The product's median from recent, non-flagged paid prices and its online prices (at least 3 to judge).
function referenceMedian(db, ean, { excludeId = null, sinceDays = 180 } = {}) {
  const since = new Date(Date.now() - sinceDays * 86400000).toISOString().slice(0, 10);
  const paid = db.prepare(`SELECT price_cents FROM purchases WHERE ean = ? AND deleted_at IS NULL AND status != 'flagged' AND day >= ? AND id != ?`)
    .pluck().all(ean, since, excludeId ?? -1);
  const online = db.prepare('SELECT price_cents FROM online_prices WHERE ean = ? AND day >= ?').pluck().all(ean, since);
  const all = [...paid, ...online];
  return all.length >= 3 ? median(all) : null;
}

// More than 3× or less than a third of the median → flagged (a typo like 8,90 € for 0,89 €).
function checkOutlier(db, purchaseId) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
  if (!p) return null;
  const med = referenceMedian(db, p.ean, { excludeId: p.id });
  if (med === null) return { flagged: false, median: null };
  const flagged = p.price_cents > med * 3 || p.price_cents * 3 < med;
  if (flagged) {
    db.prepare("UPDATE purchases SET status = 'flagged', status_reason = ? WHERE id = ?")
      .run(`outlier: ${p.price_cents} vs median ${med}`, p.id);
  }
  return { flagged, median: med };
}

module.exports = { referenceMedian, checkOutlier, now };
