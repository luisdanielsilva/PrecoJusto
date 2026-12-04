// Who sees what (Part 2): visitor (not logged in), member (logged in), contributor (a verified price in the last 30 days),
// admin (the owner: always full access, owner decision 2026-12-04). In Part 1 the household (Tailscale / "who are you")
// keeps full access: it's their own app.
const CONTRIBUTOR_DAYS = 30;

function accessLevel(db, user, { now = Date.now() } = {}) {
  if (!user) return 'visitor';
  if (user.via === 'tailscale' || user.via === 'cookie') return 'household';
  const u = db.prepare('SELECT last_contribution, is_admin FROM users WHERE id = ?').get(user.id);
  if (u && u.is_admin) return 'admin';
  const last = u && u.last_contribution;
  if (last && now - Date.parse(last) <= CONTRIBUTOR_DAYS * 86400000) return 'contributor';
  return 'member';
}

const FULL = new Set(['contributor', 'household', 'admin']);

// For contributor-only routes (#89–#91, #98, #108…).
function requireContributor(db) {
  return (req, res, next) => {
    const level = accessLevel(db, req.user);
    if (FULL.has(level)) return next();
    res.status(403).json({ error: 'contributors_only', level, message: 'Isto é para quem contribui: guarda um preço verificado nos últimos 30 dias.' });
  };
}

module.exports = { accessLevel, requireContributor, CONTRIBUTOR_DAYS, FULL };

// For background jobs (no request): the household (added on the server) or a contributor by date.
function isContributorUser(db, userId, { now = Date.now() } = {}) {
  const u = db.prepare('SELECT tailscale_login, last_contribution, is_admin FROM users WHERE id = ?').get(userId);
  if (!u) return false;
  if (u.tailscale_login || u.is_admin) return true;
  return Boolean(u.last_contribution && now - Date.parse(u.last_contribution) <= CONTRIBUTOR_DAYS * 86400000);
}
module.exports.isContributorUser = isContributorUser;
