// Monthly payout report (#124). Every cent comes from the points ledger (boost cents on verified prices) and the report
// must add up to the ledger exactly: earned = already paid + due now + carried over. Under 5 € carries to next month.
const { monthRange } = require('./top-contributor');

const MINIMUM_CENTS = 500;

function payoutReport(db, month) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('month must be YYYY-MM');
  const { to } = monthRange(month);
  const earned = db.prepare(`SELECT pt.user_id, u.alias, SUM(pt.cents) AS cents FROM points pt
      JOIN purchases p ON p.id = pt.purchase_id JOIN users u ON u.id = pt.user_id
      WHERE pt.cents > 0 AND pt.created_at < ? AND p.status = 'verified' AND p.deleted_at IS NULL GROUP BY pt.user_id`).all(to);
  const paidBefore = new Map(db.prepare('SELECT user_id, SUM(cents) AS cents FROM payouts WHERE month < ? GROUP BY user_id').all(month).map((r) => [r.user_id, r.cents]));
  const rows = earned.map((e) => {
    const paid = paidBefore.get(e.user_id) || 0;
    const balance = e.cents - paid;
    const due = balance >= MINIMUM_CENTS ? balance : 0;
    return { user_id: e.user_id, alias: e.alias, earned_cents: e.cents, paid_before_cents: paid, due_cents: due, carried_cents: balance - due };
  }).sort((a, b) => b.due_cents - a.due_cents || a.user_id - b.user_id);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  // The ledger, counted independently of the per-person rows.
  const ledger = db.prepare(`SELECT COALESCE(SUM(pt.cents), 0) FROM points pt JOIN purchases p ON p.id = pt.purchase_id
      WHERE pt.created_at < ? AND p.status = 'verified' AND p.deleted_at IS NULL`).pluck().get(to);
  // Cents written for prices that are no longer verified: never paid, shown so the owner sees them.
  const unverified = db.prepare(`SELECT COALESCE(SUM(pt.cents), 0) FROM points pt LEFT JOIN purchases p ON p.id = pt.purchase_id
      WHERE pt.created_at < ? AND (p.id IS NULL OR p.status != 'verified' OR p.deleted_at IS NOT NULL)`).pluck().get(to);
  const totals = { earned_cents: sum('earned_cents'), paid_before_cents: sum('paid_before_cents'), due_cents: sum('due_cents'), carried_cents: sum('carried_cents') };
  const balanced = totals.earned_cents === ledger && totals.paid_before_cents + totals.due_cents + totals.carried_cents === ledger;
  const prizes = db.prepare(`SELECT w.month, w.user_id, u.alias, w.prize_cents, w.paid_at FROM monthly_winner w JOIN users u ON u.id = w.user_id
      WHERE w.approved_at IS NOT NULL AND w.month <= ? ORDER BY w.month`).all(month);
  return { month, minimum_cents: MINIMUM_CENTS, rows, totals, ledger_cents: ledger, unverified_cents: unverified, balanced, prizes };
}

// Writes the month's due payouts (unpaid until the owner marks them). Refuses an unbalanced report; once per month.
function recordPayouts(db, month) {
  return db.transaction(() => {
    const r = payoutReport(db, month);
    if (!r.balanced) return { ok: false, reason: 'the report does not match the ledger: nothing recorded' };
    if (db.prepare('SELECT 1 FROM payouts WHERE month >= ? LIMIT 1').get(month)) return { ok: false, reason: 'payouts for this month (or a later one) are already recorded' };
    const ins = db.prepare('INSERT INTO payouts (month, user_id, cents) VALUES (?, ?, ?)');
    const due = r.rows.filter((x) => x.due_cents > 0);
    for (const x of due) ins.run(month, x.user_id, x.due_cents);
    return { ok: true, recorded: due.length, cents: r.totals.due_cents };
  })();
}

function markPaid(db, id, { method, reference = null }) {
  if (!method) return { ok: false, reason: 'say how it was paid (method)' };
  const ok = db.prepare("UPDATE payouts SET paid_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), method = ?, reference = ? WHERE id = ? AND paid_at IS NULL")
    .run(method, reference, id).changes === 1;
  return ok ? { ok: true } : { ok: false, reason: 'no unpaid payout with that id' };
}

module.exports = { payoutReport, recordPayouts, markPaid, MINIMUM_CENTS };
