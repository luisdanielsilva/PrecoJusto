// Missions (#116): prices nobody has checked recently — a product verified at a store before, but not in the last 30 days.
// Refreshing one earns extra POINTS (no money).
const MISSION_DAYS = 30;
const MISSION_POINTS = 5;

const daysBefore = (day, n) => new Date(new Date(`${day}T12:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10);

function openMissions(db, { today, limit = 30 } = {}) {
  const since = daysBefore(today, MISSION_DAYS);
  return db.prepare(`
    SELECT p.ean, pr.name, pr.quantity, p.store_id, s.name AS store, s.chain, MAX(p.day) AS last_checked
    FROM purchases p JOIN products pr ON pr.ean = p.ean JOIN stores s ON s.id = p.store_id
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND s.closed = 0
    GROUP BY p.ean, p.store_id
    HAVING MAX(p.day) < ?
    ORDER BY last_checked LIMIT ?`).all(since, limit);
}

// Did this (just verified) price fulfil a mission? Earlier verified prices at this store exist, none in the 30 days before it.
function fulfilsMission(db, p) {
  const prev = db.prepare(`SELECT MAX(day) FROM purchases WHERE ean = ? AND store_id = ? AND status = 'verified' AND deleted_at IS NULL AND id != ? AND day <= ?`)
    .pluck().get(p.ean, p.store_id, p.id, p.day);
  return Boolean(prev && prev < daysBefore(p.day, MISSION_DAYS));
}

module.exports = { openMissions, fulfilsMission, MISSION_DAYS, MISSION_POINTS };
