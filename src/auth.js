// Email login: a single-use link valid 15 minutes. The link opens a page with an "Entrar" button and only that
// button (a POST) uses the token, so mail scanners that open links by themselves can't burn it.
// The same email carries a 6-digit code to type into the app instead. That is how the home-screen app signs in: on an
// iPhone it keeps its own cookies, and email links always open in Safari. Guessing is bounded: only the newest code for
// an address works, 5 wrong tries end it, and after 10 wrong codes in 24 h only the link works for that address.
const crypto = require('node:crypto');
const express = require('express');
const { sendMail } = require('./mail');

const TOKEN_MINUTES = 15;
const SESSION_DAYS = 180;
const SESSION_COOKIE = 'pj_session';
const CODE_TRIES = 5;
const CODE_FAILS_PER_DAY = 10;
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
const validEmail = (e) => typeof e === 'string' && e.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.trim());
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const codeHash = (tokenHash, code) => hash(`${tokenHash}:${code}`);

// → { token, code }: the link's token and the 6-digit code, both for the same single-use login.
function createLogin(db, email, { now = Date.now(), ip = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const th = hash(token);
  db.prepare('INSERT INTO login_tokens (token_hash, email, expires_at, ip, code_hash) VALUES (?, ?, ?, ?, ?)')
    .run(th, email, iso(now + TOKEN_MINUTES * 60000), ip, codeHash(th, code));
  return { token, code };
}
const createLoginToken = (db, email, opts) => createLogin(db, email, opts).token;

// → { ok: true, email } | { ok: false, reason: 'unknown' | 'used' | 'expired' }
function consumeLoginToken(db, token, { now = Date.now() } = {}) {
  const row = typeof token === 'string' && db.prepare('SELECT * FROM login_tokens WHERE token_hash = ?').get(hash(token));
  if (!row) return { ok: false, reason: 'unknown' };
  if (row.used_at) return { ok: false, reason: 'used' };
  if (row.expires_at < iso(now)) return { ok: false, reason: 'expired' };
  const r = db.prepare('UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(iso(now), row.token_hash);
  if (r.changes !== 1) return { ok: false, reason: 'used' }; // two clicks at the same moment: only one wins
  return { ok: true, email: row.email };
}

// → { ok: true, email } | { ok: false, reason: 'bad' | 'wrong' | 'expired' | 'locked' }
function consumeLoginCode(db, email, code, { now = Date.now() } = {}) {
  const e = String(email || '').trim().toLowerCase();
  const c = String(code || '').replace(/\s/g, '');
  if (!validEmail(e) || !/^\d{6}$/.test(c)) return { ok: false, reason: 'bad' };
  const fails = db.prepare('SELECT COALESCE(SUM(code_tries), 0) FROM login_tokens WHERE email = ? AND expires_at > ?')
    .pluck().get(e, iso(now - 86400000 + TOKEN_MINUTES * 60000)); // tokens created in the last 24 h
  if (fails >= CODE_FAILS_PER_DAY) return { ok: false, reason: 'locked' };
  const row = db.prepare('SELECT rowid, token_hash, code_hash, code_tries, used_at, expires_at FROM login_tokens WHERE email = ? AND code_hash IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1').get(e);
  if (!row || row.used_at || row.expires_at < iso(now) || row.code_tries >= CODE_TRIES) return { ok: false, reason: 'expired' };
  const a = Buffer.from(row.code_hash, 'hex');
  const b = Buffer.from(codeHash(row.token_hash, c), 'hex');
  if (!crypto.timingSafeEqual(a, b)) {
    db.prepare('UPDATE login_tokens SET code_tries = code_tries + 1 WHERE rowid = ?').run(row.rowid);
    return { ok: false, reason: 'wrong' };
  }
  const r = db.prepare('UPDATE login_tokens SET used_at = ? WHERE rowid = ? AND used_at IS NULL').run(iso(now), row.rowid);
  if (r.changes !== 1) return { ok: false, reason: 'expired' };
  return { ok: true, email: e };
}

function userForEmail(db, email, onNew = () => {}) {
  const e = email.trim().toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(e);
  if (u) return u;
  // Never derive a visible name from the address: shared screens show the alias the person picks (#73).
  const { lastInsertRowid } = db.prepare('INSERT INTO users (name, email) VALUES (?, ?)').run('Novo membro', e);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid);
  onNew(user);
  return user;
}

function createSession(db, userId, { now = Date.now() } = {}) {
  const id = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash(id), userId, iso(now + SESSION_DAYS * 86400000));
  return id;
}

function sessionUser(db, cookieValue, { now = Date.now() } = {}) {
  if (!cookieValue) return null;
  return db.prepare(`SELECT u.id, u.name, u.alias FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id_hash = ? AND s.expires_at > ?`).get(hash(cookieValue), iso(now)) || null;
}

const page = (title, body) => `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Preços</title><link rel="stylesheet" href="legal.css"></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`;

// Nobody can flood an inbox or try tokens at scale: at most 5 links per email and 20 per IP per hour.
// Counted from login_tokens, so the limits survive a restart.
function loginLimiter(db, { perEmail = 5, perIp = 20, now = () => Date.now() } = {}) {
  return (email, ip) => {
    const since = iso(now() - 3600000);
    if (db.prepare('SELECT COUNT(*) FROM login_tokens WHERE email = ? AND created_at > ?').pluck().get(email, since) >= perEmail) {
      return 'Já pedimos vários links para este email na última hora. Espera um pouco.';
    }
    if (ip && db.prepare('SELECT COUNT(*) FROM login_tokens WHERE ip = ? AND created_at > ?').pluck().get(ip, since) >= perIp) {
      return 'Demasiados pedidos a partir desta ligação. Espera um pouco.';
    }
    return null;
  };
}

function authRoutes(db, { secureCookies = false, send = sendMail, appUrl = () => process.env.APP_URL || '', limiter = loginLimiter(db), events = null } = {}) {
  const r = express.Router();
  // A new account → 'user:created' (the owner's Telegram message waits there for the alias).
  const onNew = (user) => events && events.emit('user:created', user.id);

  // Ask for a link. Same answer whether or not the address is known (no account guessing).
  r.post('/api/auth/request', express.json(), async (req, res) => {
    const email = req.body && req.body.email;
    if (!validEmail(email)) return res.status(400).json({ error: 'bad_email', message: 'Escreve um email válido.' });
    const e = email.trim().toLowerCase();
    if (limiter) {
      const limited = limiter(e, req.ip);
      if (limited) return res.status(429).json({ error: 'rate_limited', message: limited });
    }
    const { token, code } = createLogin(db, e, { ip: req.ip });
    const link = `${String(appUrl()).replace(/\/?$/, '/')}entrar?t=${token}`;
    await send({
      to: e,
      subject: 'Entrar no Preços',
      text: `O teu código para entrar no Preços: ${code}\n\nEscreve-o na app nos próximos ${TOKEN_MINUTES} minutos. Ou abre este link e toca em «Entrar»:\n\n${link}\n\nSe não foste tu, ignora este email.`,
      html: `<p>O teu código para entrar no Preços:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>Escreve-o na app nos próximos ${TOKEN_MINUTES} minutos. Ou abre o link e toca em «Entrar»:</p><p><a href="${esc(link)}">Entrar no Preços</a></p><p style="color:#666">Se não foste tu, ignora este email.</p>`,
    }).catch(() => {});
    res.json({ ok: true, message: 'Se o email estiver certo, vais receber um código e um link para entrar.' });
  });

  // The code from the email, typed into the app: signs in this app (the home-screen one included).
  r.post('/api/auth/code', express.json(), (req, res) => {
    const result = consumeLoginCode(db, req.body && req.body.email, req.body && req.body.code);
    if (!result.ok) {
      const message = {
        bad: 'O código tem 6 algarismos.',
        wrong: 'Código errado. Usa o do último email que recebeste.',
        expired: 'Este código já não é válido. Pede um novo.',
        locked: 'Demasiados códigos errados para este email. Usa o link do email ou tenta amanhã.',
      }[result.reason];
      return res.status(result.reason === 'locked' ? 429 : 400).json({ error: `code_${result.reason}`, message });
    }
    const user = userForEmail(db, result.email, onNew);
    res.cookie(SESSION_COOKIE, createSession(db, user.id), { httpOnly: true, secure: secureCookies, sameSite: 'lax', maxAge: SESSION_DAYS * 86400000, path: '/' });
    res.json({ ok: true });
  });

  // The link only shows a button; nothing is used up by opening it.
  r.get('/entrar', (req, res) => {
    const t = String(req.query.t || '');
    res.set('Cache-Control', 'no-store').type('html').send(page('Entrar no Preços', `<p>Toca no botão para entrar neste dispositivo.</p>
      <form method="post" action="entrar"><input type="hidden" name="t" value="${esc(t)}"><button type="submit" style="font:inherit;padding:12px 18px;border:0;border-radius:12px;background:#0b7a3e;color:#fff">Entrar</button></form>`));
  });

  r.post('/entrar', express.urlencoded({ extended: false }), (req, res) => {
    const result = consumeLoginToken(db, req.body && req.body.t);
    if (!result.ok) {
      const why = { unknown: 'Este link não é válido.', used: 'Este link já foi usado.', expired: 'Este link expirou (são 15 minutos).' }[result.reason];
      return res.status(400).type('html').send(page('Não deu para entrar', `<p>${why} Pede um novo na app.</p><p><a href="./">Voltar ao Preços</a></p>`));
    }
    const user = userForEmail(db, result.email, onNew);
    res.cookie(SESSION_COOKIE, createSession(db, user.id), { httpOnly: true, secure: secureCookies, sameSite: 'lax', maxAge: SESSION_DAYS * 86400000, path: '/' });
    res.redirect(303, './');
  });

  r.post('/api/auth/logout', (req, res) => {
    const v = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    if (v) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(hash(decodeURIComponent(v.slice(SESSION_COOKIE.length + 1))));
    res.clearCookie(SESSION_COOKIE, { path: '/' }).json({ ok: true });
  });
  return r;
}

module.exports = { authRoutes, loginLimiter, createLogin, createLoginToken, consumeLoginToken, consumeLoginCode, createSession, sessionUser, SESSION_COOKIE, TOKEN_MINUTES };
