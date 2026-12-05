// Impact stats (#117): +1 view for each person whose verified prices are behind what someone was shown.
// Viewers are never recorded; the viewer's own prices don't count as views.
function countViews(db, ownerIds, viewerId = null) {
  const month = new Date().toISOString().slice(0, 7);
  const inc = db.prepare('INSERT INTO impact (user_id, month, views) VALUES (?, ?, 1) ON CONFLICT (user_id, month) DO UPDATE SET views = views + 1');
  db.transaction(() => { for (const id of new Set(ownerIds)) if (id > 0 && id !== viewerId) inc.run(id, month); })();
}

function ownersOf(db, ean, { days = 365 } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  return db.prepare("SELECT DISTINCT user_id FROM purchases WHERE ean = ? AND status = 'verified' AND deleted_at IS NULL AND day >= ?").pluck().all(ean, since);
}

function profile(db, userId) {
  const month = new Date().toISOString().slice(0, 7);
  const { totals } = require('./points');
  const all = totals(db, userId);
  const thisMonth = totals(db, userId, { since: `${month}-01` });
  return {
    views_this_month: db.prepare('SELECT views FROM impact WHERE user_id = ? AND month = ?').pluck().get(userId, month) || 0,
    // the total includes participation points (+1 per saved price), like the header and "Os meus pontos"
    points_total: all.points + require('./points').savedPoints(db, userId),
    points_this_month: thisMonth.points + require('./points').savedPoints(db, userId, { since: `${month}-01` }),
    verified_prices: db.prepare("SELECT COUNT(*) FROM purchases WHERE user_id = ? AND status = 'verified' AND deleted_at IS NULL").pluck().get(userId),
    stores: db.prepare("SELECT COUNT(DISTINCT store_id) FROM purchases WHERE user_id = ? AND status = 'verified' AND deleted_at IS NULL").pluck().get(userId),
  };
}

module.exports = { countViews, ownersOf, profile };
