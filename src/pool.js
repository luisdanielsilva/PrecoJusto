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

// ---- verification (#81) ----
const VERIFY_WINDOW_DAYS = 7;
const VERIFY_TOLERANCE = 0.02;
const PHOTO_KEEP_AFTER_VERIFIED_DAYS = 30;

function markVerified(db, id, reason) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
  if (!p || p.status !== 'pending') return false; // flagged stays flagged; verified stays verified
  const at = now();
  const deleteAfter = p.photo_path ? new Date(Date.now() + PHOTO_KEEP_AFTER_VERIFIED_DAYS * 86400000).toISOString().replace(/\.\d+Z$/, 'Z') : p.photo_delete_after;
  db.prepare("UPDATE purchases SET status = 'verified', verified_at = ?, status_reason = ?, photo_delete_after = ? WHERE id = ?").run(at, reason, deleteAfter, id);
  if (p.user_id > 0) db.prepare('UPDATE users SET last_contribution = ? WHERE id = ? AND (last_contribution IS NULL OR last_contribution < ?)').run(at, p.user_id, at);
  require('./points').awardFor(db, id);
  return true;
}

// Rules: a receipt; or a second person's price for the same product and store within 7 days and 2 %;
// (a label photo whose read price matches is applied by verifyByLabel, from src/label-read.js, #121). A flagged price is never verified.
function runVerification(db, id) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!p || p.status !== 'pending') return { verified: false };
  if (p.proof === 'receipt') return { verified: markVerified(db, id, 'receipt'), rule: 'receipt' };
  const day = (d, n) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  const others = db.prepare(`SELECT * FROM purchases WHERE ean = ? AND store_id = ? AND user_id != ? AND id != ? AND deleted_at IS NULL
    AND status != 'flagged' AND day BETWEEN ? AND ?`).all(p.ean, p.store_id, p.user_id, p.id, day(p.day, -VERIFY_WINDOW_DAYS), day(p.day, VERIFY_WINDOW_DAYS));
  const match = others.find((o) => Math.abs(o.price_cents - p.price_cents) <= Math.max(o.price_cents, p.price_cents) * VERIFY_TOLERANCE);
  if (match) {
    markVerified(db, p.id, `confirmed by another person (#${match.id})`);
    markVerified(db, match.id, `confirmed by another person (#${p.id})`);
    return { verified: true, rule: 'second_person', with: match.id };
  }
  return { verified: false };
}

// #121 reads the label photo; when the read price equals the typed one, the price is verified.
function verifyByLabel(db, id, readCents) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
  if (!p || p.proof !== 'label_photo' || p.photo_dupe_of || !Number.isInteger(readCents)) return { verified: false };
  if (readCents !== p.price_cents) return { verified: false, mismatch: true };
  return { verified: markVerified(db, id, 'label photo matches'), rule: 'label' };
}

module.exports.runVerification = runVerification;
module.exports.verifyByLabel = verifyByLabel;
module.exports.markVerified = markVerified;
