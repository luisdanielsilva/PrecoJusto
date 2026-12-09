// Who is making this request (Part 1, no login):
//  1. `Tailscale-User-Login`, added by `tailscale serve` for tailnet users, mapped to users.tailscale_login;
//  2. otherwise a signed cookie set once on the "Quem és tu?" screen.
// The server only listens on 127.0.0.1, so these headers can only come through tailscale serve.
const crypto = require('node:crypto');
const express = require('express');

const COOKIE = 'pj_user';
const MAX_AGE_MS = 400 * 24 * 3600 * 1000; // browsers cap cookies at 400 days

const sign = (secret, value) => crypto.createHmac('sha256', secret).update(String(value)).digest('base64url');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function readCookieUserId(req, secret) {
  const raw = parseCookies(req.headers.cookie)[COOKIE];
  if (!raw) return null;
  const [id, sig] = raw.split('.');
  if (!/^\d+$/.test(id) || !sig) return null;
  const expected = sign(secret, id);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return Number(id);
}

const { sessionUser, SESSION_COOKIE } = require('./auth');
const { setAlias } = require('./alias');
const { deleteAccount } = require('./delete-account');
const { accessLevel } = require('./access');

// publicMode (Part 2): only real login sessions count. The Tailscale header and the "who are you" cookie are ignored.
function identify(db, secret, { publicMode = false } = {}) {
  const byLogin = db.prepare('SELECT id, name FROM users WHERE tailscale_login = ?');
  const byId = db.prepare('SELECT id, name FROM users WHERE id = ?');
  return (req, res, next) => {
    const login = publicMode ? null : req.get('Tailscale-User-Login');
    if (login) {
      const user = byLogin.get(login);
      req.user = user ? { ...user, via: 'tailscale' } : null;
      req.tailscaleLogin = login;
    }
    if (!req.user) {
      const s = sessionUser(db, parseCookies(req.headers.cookie)[SESSION_COOKIE]);
      if (s) req.user = { ...s, via: 'session' };
    }
    if (!req.user && !publicMode) {
      const id = readCookieUserId(req, secret);
      const user = id && byId.get(id);
      if (user) req.user = { ...user, via: 'cookie' };
    }
    next();
  };
}

function requireUser(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: 'unknown_user', message: 'Tens de entrar primeiro.' });
}

function identityRoutes(db, secret, { secureCookies = false, publicMode = false } = {}) {
  const r = express.Router();
  r.get('/me', (req, res) => {
    if (!req.user) return requireUser(req, res);
    const u = db.prepare('SELECT alias, email, is_pro FROM users WHERE id = ?').get(req.user.id);
    const shown = u.alias || req.user.name;
    res.json({ id: req.user.id, name: shown, alias: u.alias || null, via: req.user.via, level: accessLevel(db, req.user), needs_alias: Boolean(u.email && !u.alias && req.user.via === 'session'), pro: Boolean(u.is_pro) });
  });
  r.post('/me/alias', express.json(), (req, res) => {
    if (!req.user) return requireUser(req, res);
    const r2 = setAlias(db, req.user.id, req.body && req.body.alias);
    if (!r2.ok) return res.status(400).json({ error: 'bad_alias', message: r2.message });
    req.app.locals.events?.emit('user:alias', req.user.id);
    res.json({ alias: r2.alias });
  });
  // Delete my account. Needs the word APAGAR, so a stray tap can't do it.
  r.post('/me/delete', express.json(), (req, res) => {
    if (!req.user) return requireUser(req, res);
    if (!req.body || req.body.confirm !== 'APAGAR') return res.status(400).json({ error: 'confirm', message: 'Escreve APAGAR para confirmar.' });
    const result = deleteAccount(db, req.user.id);
    res.clearCookie('pj_session', { path: '/' }).clearCookie(COOKIE, { path: '/' }).json(result);
  });
  // Names to choose from on the "Quem és tu?" screen. Part 1 only (private tailnet).
  r.get('/users', (req, res, next) => {
    if (publicMode) return next(); // Part 2: no list of people, ever
    res.json(db.prepare('SELECT id, name FROM users WHERE email IS NULL OR tailscale_login IS NOT NULL ORDER BY name').all());
  });
  r.post('/me', express.json(), (req, res, next) => {
    if (publicMode) return next(); // Part 2: you are who your session says
    const id = Number(req.body && req.body.user_id);
    const user = Number.isInteger(id) && db.prepare('SELECT id, name FROM users WHERE id = ?').get(id);
    if (!user) return res.status(400).json({ error: 'bad_user' });
    res.cookie(COOKIE, `${id}.${sign(secret, id)}`, {
      httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: MAX_AGE_MS, path: '/',
    });
    res.json({ id: user.id, name: user.name, via: 'cookie' });
  });
  return r;
}

module.exports = { identify, requireUser, identityRoutes, sign, COOKIE };
