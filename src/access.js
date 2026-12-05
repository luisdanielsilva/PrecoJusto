// Who sees what (Part 2): visitor (not logged in), member (logged in), contributor (a verified price in the last 30 days),
// top ("Contribuidor de topo": the top 10 % by verified points in 90 days, or granted by the owner) who also sees the
// full price statistics, and admin (the owner: always everything, owner decisions 2026-12-04/05). In Part 1 the household (Tailscale / "who are you")
// keeps full access: it's their own app.
const CONTRIBUTOR_DAYS = 30;
const TOP_DAYS = 90;
const TOP_SHARE = 0.1;
const TOP_MIN_POINTS = 10; // while there are few people, one or two prices don't make anyone "top"

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

// Where you stand for "Contribuidor de topo": verified points in the last 90 days, ranked against everyone with points
// (admins and banned people aside: admins are in anyway and don't take a place). The top 10 % (at least one place)
// qualify, ties included, if they have at least TOP_MIN_POINTS.
function topStanding(db, userId, { now = Date.now() } = {}) {
  const rows = db.prepare(`SELECT pt.user_id, SUM(pt.points) AS pts FROM points pt JOIN users u ON u.id = pt.user_id
    WHERE pt.created_at > ? AND u.is_admin = 0 AND u.banned_at IS NULL
    GROUP BY pt.user_id HAVING pts > 0 ORDER BY pts DESC`).all(iso(now - TOP_DAYS * 86400000));
  const places = Math.max(1, Math.ceil(rows.length * TOP_SHARE));
  const cutoff = Math.max(TOP_MIN_POINTS, rows.length ? rows[Math.min(places, rows.length) - 1].pts : 0);
  const mine = rows.find((r) => r.user_id === userId);
  const points = mine ? mine.pts : 0;
  return { points, cutoff, top: points >= cutoff, rank: mine ? rows.filter((r) => r.pts > points).length + 1 : null, of: rows.length, days: TOP_DAYS };
}

function accessLevel(db, user, { now = Date.now() } = {}) {
  if (!user) return 'visitor';
  if (user.via === 'tailscale' || user.via === 'cookie') return 'household';
  const u = db.prepare('SELECT last_contribution, is_admin, top_grant FROM users WHERE id = ?').get(user.id);
  if (u && u.is_admin) return 'admin';
  if (u && (u.top_grant || topStanding(db, user.id, { now }).top)) return 'top';
  const last = u && u.last_contribution;
  if (last && now - Date.parse(last) <= CONTRIBUTOR_DAYS * 86400000) return 'contributor';
  return 'member';
}

const FULL = new Set(['contributor', 'top', 'household', 'admin']);
// The full price statistics (per store, distribution, store index, movers, trend).
const STATS = new Set(['top', 'household', 'admin']);

// For contributor-only routes (#89–#91, #98, #108…).
function requireContributor(db) {
  return (req, res, next) => {
    const level = accessLevel(db, req.user);
    if (FULL.has(level)) return next();
    res.status(403).json({ error: 'contributors_only', level, message: 'Isto é para quem contribui: guarda um preço verificado nos últimos 30 dias.' });
  };
}

function requireStats(db) {
  return (req, res, next) => {
    const level = accessLevel(db, req.user);
    if (STATS.has(level)) return next();
    res.status(403).json({ error: 'top_only', level, message: 'As estatísticas completas são para os contribuidores de topo: os 10 % com mais pontos verificados nos últimos 90 dias.' });
  };
}

module.exports = { accessLevel, requireContributor, requireStats, topStanding, CONTRIBUTOR_DAYS, TOP_DAYS, TOP_SHARE, TOP_MIN_POINTS, FULL, STATS };

// For background jobs (no request): the household (added on the server) or a contributor by date.
function isContributorUser(db, userId, { now = Date.now() } = {}) {
  const u = db.prepare('SELECT tailscale_login, last_contribution, is_admin FROM users WHERE id = ?').get(userId);
  if (!u) return false;
  if (u.tailscale_login || u.is_admin) return true;
  return Boolean(u.last_contribution && now - Date.parse(u.last_contribution) <= CONTRIBUTOR_DAYS * 86400000);
}
module.exports.isContributorUser = isContributorUser;
