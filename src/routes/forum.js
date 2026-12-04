const express = require('express');
const { requireContributor } = require('../access');
const { todayLisbon } = require('../../public/js/format.mjs');

const text = (v, min, max) => (typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim().replace(/\r\n/g, '\n') : null);
const BOT_NAME = 'Preços (bot)';

function addPost(db, threadId, userId, body, { isBot = false } = {}) {
  const { lastInsertRowid } = db.prepare('INSERT INTO posts (thread_id, user_id, body, is_bot) VALUES (?, ?, ?, ?)').run(threadId, userId, body, isBot ? 1 : 0);
  db.prepare("UPDATE threads SET last_post_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(threadId);
  return lastInsertRowid;
}

// Hidden posts disappear for everyone except the admin, who sees them marked.
function threadPosts(db, threadId, { admin = false } = {}) {
  return db.prepare(`SELECT p.id, p.body, p.created_at, p.is_bot, p.hidden, CASE WHEN p.is_bot THEN ? ELSE COALESCE(u.alias, u.name) END AS by
    FROM posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.thread_id = ? AND (p.hidden = 0 OR ?) ORDER BY p.created_at, p.id`).all(BOT_NAME, threadId, admin ? 1 : 0);
}

function forumRoutes(db) {
  const r = express.Router();
  const only = requireContributor(db);

  // ---- deal comments (#110) ----
  r.get('/deals/:id/comments', only, (req, res) => {
    const t = db.prepare("SELECT id FROM threads WHERE kind = 'deal' AND deal_id = ?").get(Number(req.params.id));
    res.json({ comments: t ? threadPosts(db, t.id, { admin: require('./moderation').isAdmin(db, req.user) }) : [] });
  });
  r.post('/deals/:id/comments', only, express.json(), (req, res) => {
    const d = db.prepare('SELECT id FROM deals WHERE id = ? AND hidden = 0 AND ends >= ?').get(Number(req.params.id), todayLisbon());
    if (!d) return res.status(404).json({ error: 'not_found' });
    const body = text(req.body && req.body.body, 1, 1000);
    if (!body) return res.status(400).json({ error: 'bad_body', message: 'O comentário deve ter entre 1 e 1000 caracteres.' });
    db.prepare("INSERT OR IGNORE INTO threads (kind, deal_id, user_id) VALUES ('deal', ?, ?)").run(d.id, req.user.id);
    const t = db.prepare("SELECT id FROM threads WHERE kind = 'deal' AND deal_id = ?").get(d.id);
    res.status(201).json({ id: addPost(db, t.id, req.user.id, body) });
  });

  // ---- the general forum (#111) ----
  r.get('/forum', only, (req, res) => {
    res.json({ threads: db.prepare(`
      SELECT t.id, t.title, t.is_bot, t.created_at, COALESCE(t.last_post_at, t.created_at) AS active_at,
             CASE WHEN t.is_bot THEN ? ELSE COALESCE(u.alias, u.name) END AS by,
             (SELECT COUNT(*) FROM posts p WHERE p.thread_id = t.id AND p.hidden = 0) AS posts
      FROM threads t LEFT JOIN users u ON u.id = t.user_id
      WHERE t.kind = 'forum' AND t.hidden = 0 ORDER BY active_at DESC LIMIT 50`).all(BOT_NAME) });
  });
  r.post('/forum', only, express.json(), (req, res) => {
    const title = text(req.body && req.body.title, 3, 100);
    const body = text(req.body && req.body.body, 1, 1000);
    if (!title || !body) return res.status(400).json({ error: 'bad_thread', message: 'Título de 3 a 100 caracteres e mensagem de 1 a 1000.' });
    const { lastInsertRowid: id } = db.prepare("INSERT INTO threads (kind, title, user_id) VALUES ('forum', ?, ?)").run(title, req.user.id);
    addPost(db, id, req.user.id, body);
    res.status(201).json({ id });
  });
  r.get('/forum/:id', only, (req, res) => {
    const t = db.prepare(`SELECT t.id, t.title, t.is_bot, CASE WHEN t.is_bot THEN ? ELSE COALESCE(u.alias, u.name) END AS by
      FROM threads t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ? AND t.kind = 'forum' AND t.hidden = 0`).get(BOT_NAME, Number(req.params.id));
    if (!t) return res.status(404).json({ error: 'not_found' });
    res.json({ thread: t, posts: threadPosts(db, t.id, { admin: require('./moderation').isAdmin(db, req.user) }) });
  });
  r.post('/forum/:id', only, express.json(), (req, res) => {
    const t = db.prepare("SELECT id FROM threads WHERE id = ? AND kind = 'forum' AND hidden = 0").get(Number(req.params.id));
    if (!t) return res.status(404).json({ error: 'not_found' });
    const body = text(req.body && req.body.body, 1, 1000);
    if (!body) return res.status(400).json({ error: 'bad_body', message: 'A mensagem deve ter entre 1 e 1000 caracteres.' });
    res.status(201).json({ id: addPost(db, t.id, req.user.id, body) });
  });
  return r;
}

module.exports = { forumRoutes, addPost, BOT_NAME };
