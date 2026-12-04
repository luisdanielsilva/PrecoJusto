const express = require('express');
const { requireContributor } = require('../access');

const TABLE = { deal: 'deals', post: 'posts', thread: 'threads' };
const isAdmin = (db, user) => Boolean(user && db.prepare('SELECT is_admin FROM users WHERE id = ?').pluck().get(user.id));

function requireAdmin(db) {
  return (req, res, next) => (isAdmin(db, req.user) ? next() : res.status(403).json({ error: 'admins_only' }));
}

// A banned account can still read and log in, but can't post anything.
function notBanned(db) {
  return (req, res, next) => {
    if (req.method === 'GET' || !req.user) return next();
    const banned = db.prepare('SELECT banned_at FROM users WHERE id = ?').pluck().get(req.user.id);
    if (banned && /^\/(deals|forum|purchase|scan|receipt)/.test(req.path)) return res.status(403).json({ error: 'banned', message: 'Esta conta foi suspensa.' });
    next();
  };
}

function moderationRoutes(db) {
  const r = express.Router();
  r.post('/report', requireContributor(db), express.json(), (req, res) => {
    const { kind, id, reason } = req.body || {};
    if (!TABLE[kind] || !Number.isInteger(id)) return res.status(400).json({ error: 'bad_report' });
    if (!db.prepare(`SELECT 1 FROM ${TABLE[kind]} WHERE id = ?`).get(id)) return res.status(404).json({ error: 'not_found' });
    db.prepare('INSERT OR IGNORE INTO reports (kind, target_id, user_id, reason) VALUES (?, ?, ?, ?)')
      .run(kind, id, req.user.id, typeof reason === 'string' ? reason.trim().slice(0, 200) : null);
    res.status(201).json({ ok: true, message: 'Obrigado. Vamos ver.' });
  });
  const admin = requireAdmin(db);
  r.get('/mod/reports', admin, (req, res) => {
    res.json({ reports: db.prepare(`SELECT kind, target_id, COUNT(*) AS reports, GROUP_CONCAT(reason, ' | ') AS reasons, MIN(created_at) AS first
      FROM reports WHERE status = 'open' GROUP BY kind, target_id ORDER BY reports DESC, first`).all() });
  });
  r.post('/mod/hide', admin, express.json(), (req, res) => {
    const { kind, id, hidden = true } = req.body || {};
    if (!TABLE[kind] || !Number.isInteger(id)) return res.status(400).json({ error: 'bad_request' });
    db.prepare(`UPDATE ${TABLE[kind]} SET hidden = ? WHERE id = ?`).run(hidden ? 1 : 0, id);
    db.prepare("UPDATE reports SET status = 'done' WHERE kind = ? AND target_id = ?").run(kind, id);
    res.json({ ok: true });
  });
  r.post('/mod/ban', admin, express.json(), (req, res) => {
    const { user_id: uid, banned = true } = req.body || {};
    if (!Number.isInteger(uid) || isAdmin(db, { id: uid })) return res.status(400).json({ error: 'bad_request' });
    db.prepare('UPDATE users SET banned_at = ? WHERE id = ?').run(banned ? new Date().toISOString() : null, uid);
    if (banned) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
    res.json({ ok: true });
  });
  return r;
}

module.exports = { moderationRoutes, notBanned, isAdmin };
