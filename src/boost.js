// The 500 € boost (#119): 5 cents for the first verified price of a national-brand product at a store, while the boost
// runs and while the 300 € gaps budget lasts. Pro scanners get 8 cents (#120). Never a cent beyond the budget.
const { earnsCents } = require('./brands');

function activeBoost(db, day) {
  return db.prepare('SELECT * FROM boost WHERE starts <= ? AND ends >= ? ORDER BY id DESC LIMIT 1').get(day, day) || null;
}

function gapsSpent(db, boostId) {
  return db.prepare("SELECT COALESCE(SUM(cents), 0) FROM points WHERE reason IN ('boost_gap', 'boost_gap_pro') AND created_at >= (SELECT starts FROM boost WHERE id = ?)").pluck().get(boostId);
}

// Called from the points rule. Returns a ledger entry with cents, or nothing.
function boostEntry(db, p) {
  const b = activeBoost(db, p.day);
  if (!b || p.proof === 'online' || p.photo_dupe_of || !earnsCents(db, p.ean)) return null; // a reused photo never earns (#122)
  const earlier = db.prepare("SELECT 1 FROM purchases WHERE ean = ? AND store_id = ? AND status = 'verified' AND deleted_at IS NULL AND id != ? AND (verified_at < ? OR (verified_at = ? AND id < ?))")
    .get(p.ean, p.store_id, p.id, p.verified_at, p.verified_at, p.id);
  if (earlier) return null; // only the FIRST verified price of this product at this store
  // #121: a label photo earns cents only once its read price matches the typed one (held back until it's read).
  if (p.proof === 'label_photo' && p.label_check !== 'match' && require('./label-read').labelReadingOn()) return null;
  const pro = Boolean(db.prepare('SELECT is_pro FROM users WHERE id = ?').pluck().get(p.user_id));
  if (pro) {
    // Pro scanners are paid more, so every check must pass — otherwise nothing (not even the normal 5 c).
    const check = require('./pro').proCheck(db, p);
    db.prepare('UPDATE purchases SET pro_check = ? WHERE id = ?').run(check, p.id);
    if (check !== 'ok') return null;
  }
  const cents = pro ? b.pro_cents : b.per_price_cents;
  if (gapsSpent(db, b.id) + cents > b.gaps_cents) return null; // budget used up: no more cents
  return { reason: pro ? 'boost_gap_pro' : 'boost_gap', points: 0, cents };
}

function boostStatus(db, today) {
  const b = db.prepare('SELECT * FROM boost ORDER BY id DESC LIMIT 1').get();
  if (!b) return { active: false };
  const spent = gapsSpent(db, b.id);
  return { active: b.starts <= today && b.ends >= today, city: b.city, starts: b.starts, ends: b.ends,
    gaps_budget_cents: b.gaps_cents, gaps_spent_cents: spent, gaps_left_cents: Math.max(0, b.gaps_cents - spent),
    prize_cents: b.prize_cents, reserve_cents: b.reserve_cents, per_price_cents: b.per_price_cents,
    prize_left_cents: Math.max(0, b.prize_cents - require('./top-contributor').prizeCommitted(db, b.id)),
    last_winner: require('./top-contributor').latestWinner(db) };
}

module.exports = { activeBoost, boostEntry, boostStatus, gapsSpent };
