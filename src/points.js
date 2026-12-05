// The points ledger (#114). Points are granted only for VERIFIED prices; each entry names the price it came from.
function awardFor(db, purchaseId) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
  if (!p || p.status !== 'verified' || p.user_id <= 0) return [];
  const entries = pointsFor(db, p);
  const ins = db.prepare('INSERT OR IGNORE INTO points (user_id, purchase_id, reason, points, cents) VALUES (?, ?, ?, ?, ?)');
  // One transaction: the budget check in boostEntry and the insert can't be split by another award.
  return db.transaction(() => entries.filter((e) => ins.run(p.user_id, p.id, e.reason, e.points, e.cents || 0).changes === 1))();
}

// Quality weights (#115): a receipt or a label photo beats a typed price; the FIRST verified price for a product at a
// store in an ISO week is worth most (it's the one that adds new information). Each rule is its own ledger line.
const BASE = { typed: 1, label_photo: 2, receipt: 2, online: 0 };
const FIRST_OF_WEEK = 3;

function isoWeek(day) { return require('./emails/send-weekly').isoWeek(day); }

let pointsFor = (db, p) => {
  const proof = p.proof === 'label_photo' && p.photo_dupe_of ? 'typed' : p.proof; // a reused photo counts as typed (#122)
  const out = [{ reason: `verified_${proof}`, points: BASE[proof] ?? 1 }];
  const week = isoWeek(p.day);
  const earlier = db.prepare(`SELECT id, day FROM purchases WHERE ean = ? AND store_id = ? AND status = 'verified' AND deleted_at IS NULL AND id != ?
    AND verified_at <= ?`).all(p.ean, p.store_id, p.id, p.verified_at || '9999');
  if (!earlier.some((e) => isoWeek(e.day) === week)) out.push({ reason: 'first_of_week', points: FIRST_OF_WEEK });
  const { fulfilsMission, MISSION_POINTS } = require('./missions');
  if (fulfilsMission(db, p)) out.push({ reason: 'mission', points: MISSION_POINTS });
  const boost = require('./boost').boostEntry(db, p);
  if (boost) out.push(boost);
  return out.filter((e) => e.points > 0 || e.cents > 0);
};
function setPointsRule(fn) { pointsFor = fn; }

// Audit: any point whose price is not verified (should always be empty).
function orphanPoints(db) {
  return db.prepare(`SELECT pt.* FROM points pt LEFT JOIN purchases p ON p.id = pt.purchase_id
    WHERE p.id IS NULL OR p.status != 'verified' OR p.deleted_at IS NOT NULL`).all();
}

function totals(db, userId, { since = '2000-01-01' } = {}) {
  return db.prepare('SELECT COALESCE(SUM(points), 0) AS points, COALESCE(SUM(cents), 0) AS cents FROM points WHERE user_id = ? AND created_at >= ?').get(userId, since);
}

// What a person sees about their own points: totals, where they came from, the latest prices that earned them, prices
// still waiting for confirmation (they earn on confirmation), and the rules (from the same constants that award them).
const PENDING_DAYS = 7; // a typed price can still be confirmed by a second person within 7 days (src/pool.js)
function pointsSummary(db, userId, { now = Date.now() } = {}) {
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
  const month = new Date(now).toISOString().slice(0, 7);
  const { MISSION_POINTS } = require('./missions');
  const byReason = db.prepare(`SELECT reason, SUM(points) AS points, COUNT(*) AS times FROM points WHERE user_id = ? AND points > 0
    GROUP BY reason ORDER BY points DESC`).all(userId);
  const recent = db.prepare(`
    SELECT pu.id, pu.day, pr.name, pr.quantity, s.name AS store, SUM(pt.points) AS points, group_concat(pt.reason) AS reasons, MAX(pt.created_at) AS at
    FROM points pt JOIN purchases pu ON pu.id = pt.purchase_id JOIN products pr ON pr.ean = pu.ean JOIN stores s ON s.id = pu.store_id
    WHERE pt.user_id = ? AND pt.points > 0 GROUP BY pu.id ORDER BY at DESC, pu.id DESC LIMIT 15`).all(userId)
    .map((r) => ({ ...r, reasons: r.reasons.split(',') }));
  const pending = db.prepare(`SELECT COUNT(*) FROM purchases WHERE user_id = ? AND status = 'pending' AND deleted_at IS NULL AND day >= ?`)
    .pluck().get(userId, new Date(now - PENDING_DAYS * 86400000).toISOString().slice(0, 10));
  return {
    total: totals(db, userId).points,
    this_month: totals(db, userId, { since: `${month}-01` }).points,
    last_90_days: totals(db, userId, { since: iso(now - 90 * 86400000) }).points,
    by_reason: byReason, recent, pending, pending_days: PENDING_DAYS,
    rules: { typed: BASE.typed, label_photo: BASE.label_photo, receipt: BASE.receipt, first_of_week: FIRST_OF_WEEK, mission: MISSION_POINTS },
  };
}

module.exports = { awardFor, orphanPoints, totals, pointsSummary, setPointsRule, BASE, FIRST_OF_WEEK };
