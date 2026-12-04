// The points ledger (#114). Points are granted only for VERIFIED prices; each entry names the price it came from.
function awardFor(db, purchaseId) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
  if (!p || p.status !== 'verified' || p.user_id <= 0) return [];
  const entries = pointsFor(db, p);
  const ins = db.prepare('INSERT OR IGNORE INTO points (user_id, purchase_id, reason, points, cents) VALUES (?, ?, ?, ?, ?)');
  return entries.filter((e) => ins.run(p.user_id, p.id, e.reason, e.points, e.cents || 0).changes === 1);
}

// Replaced by the quality weights in #115.
let pointsFor = () => [{ reason: 'verified_price', points: 1 }];
function setPointsRule(fn) { pointsFor = fn; }

// Audit: any point whose price is not verified (should always be empty).
function orphanPoints(db) {
  return db.prepare(`SELECT pt.* FROM points pt LEFT JOIN purchases p ON p.id = pt.purchase_id
    WHERE p.id IS NULL OR p.status != 'verified' OR p.deleted_at IS NOT NULL`).all();
}

function totals(db, userId, { since = '2000-01-01' } = {}) {
  return db.prepare('SELECT COALESCE(SUM(points), 0) AS points, COALESCE(SUM(cents), 0) AS cents FROM points WHERE user_id = ? AND created_at >= ?').get(userId, since);
}

module.exports = { awardFor, orphanPoints, totals, setPointsRule };
