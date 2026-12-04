// Top contributor of the month (#123): the person with the most points from VERIFIED prices that month wins a 25 € gift
// card of a chain, for as long as the boost's prize budget lasts (150 € = 6 months). The owner approves every winner.
const PRIZE_CENTS = 2500;

const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: `${month}-01`, to: `${next}-01` }; // [from, to)
};
const lastMonth = (now = new Date()) => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
};

// Points earned in the month, from prices that are still verified. Admins (who pay the prize) and banned people don't
// take part. Ties: more verified prices first, then whoever got there first.
function ranking(db, month, { limit = 10 } = {}) {
  const { from, to } = monthRange(month);
  return db.prepare(`SELECT u.id AS user_id, u.alias, SUM(pt.points) AS points, COUNT(DISTINCT pt.purchase_id) AS prices, MAX(pt.created_at) AS last_at
    FROM points pt JOIN purchases p ON p.id = pt.purchase_id JOIN users u ON u.id = pt.user_id
    WHERE pt.created_at >= ? AND pt.created_at < ? AND p.status = 'verified' AND p.deleted_at IS NULL
      AND u.is_admin = 0 AND u.banned_at IS NULL
    GROUP BY u.id HAVING SUM(pt.points) > 0
    ORDER BY points DESC, prices DESC, last_at ASC, u.id ASC LIMIT ?`).all(from, to, limit);
}

// The boost that ran during the month (overlapping it), if any.
function boostFor(db, month) {
  const { from, to } = monthRange(month);
  return db.prepare('SELECT * FROM boost WHERE starts < ? AND ends >= ? ORDER BY id DESC LIMIT 1').get(to, from) || null;
}

function prizeCommitted(db, boostId) {
  return db.prepare('SELECT COALESCE(SUM(prize_cents), 0) FROM monthly_winner WHERE boost_id = ? AND approved_at IS NOT NULL').pluck().get(boostId);
}

// Called once the month is over. Records the proposal (once); never approves it.
function proposeWinner(db, month, { now = new Date() } = {}) {
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, reason: 'month must be YYYY-MM' };
  if (monthRange(month).to > now.toISOString().slice(0, 10)) return { ok: false, reason: 'the month is not over yet' };
  const existing = db.prepare('SELECT * FROM monthly_winner WHERE month = ?').get(month);
  if (existing) return { ok: true, already: true, winner: existing };
  const b = boostFor(db, month);
  if (!b) return { ok: false, reason: 'no boost ran that month' };
  if (prizeCommitted(db, b.id) + PRIZE_CENTS > b.prize_cents) return { ok: false, reason: 'the prize budget is used up' };
  const [top] = ranking(db, month, { limit: 1 });
  if (!top) return { ok: false, reason: 'nobody earned points that month' };
  db.prepare('INSERT INTO monthly_winner (month, boost_id, user_id, points, prize_cents) VALUES (?, ?, ?, ?, ?)').run(month, b.id, top.user_id, top.points, PRIZE_CENTS);
  return { ok: true, winner: db.prepare('SELECT * FROM monthly_winner WHERE month = ?').get(month), ranking: ranking(db, month) };
}

// The owner's decision. Checks again that the winner still tops the ranking (a price may have been flagged since).
function approveWinner(db, month, approverId) {
  return db.transaction(() => {
    const w = db.prepare('SELECT * FROM monthly_winner WHERE month = ?').get(month);
    if (!w) return { ok: false, reason: 'no proposal for that month' };
    if (w.approved_at) return { ok: true, already: true, winner: w };
    const [top] = ranking(db, month, { limit: 1 });
    if (!top || top.user_id !== w.user_id) return { ok: false, reason: 'the ranking changed since the proposal: delete it and propose again' };
    const b = db.prepare('SELECT * FROM boost WHERE id = ?').get(w.boost_id);
    if (prizeCommitted(db, b.id) + w.prize_cents > b.prize_cents) return { ok: false, reason: 'the prize budget is used up' };
    db.prepare("UPDATE monthly_winner SET approved_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), approved_by = ? WHERE month = ?").run(approverId, month);
    return { ok: true, winner: db.prepare('SELECT * FROM monthly_winner WHERE month = ?').get(month) };
  })();
}

function rejectProposal(db, month) {
  return db.prepare('DELETE FROM monthly_winner WHERE month = ? AND approved_at IS NULL').run(month).changes === 1;
}

// For the public page: the latest approved winner, by alias only.
function latestWinner(db) {
  const w = db.prepare(`SELECT w.month, u.alias FROM monthly_winner w JOIN users u ON u.id = w.user_id
    WHERE w.approved_at IS NOT NULL ORDER BY w.month DESC LIMIT 1`).get();
  return w ? { month: w.month, alias: w.alias || 'anónimo' } : null;
}

module.exports = { ranking, proposeWinner, approveWinner, rejectProposal, latestWinner, prizeCommitted, lastMonth, monthRange, PRIZE_CENTS };
