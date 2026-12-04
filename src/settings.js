// Notification settings and one-click unsubscribe links (signed, per user and per email type).
const crypto = require('node:crypto');

const EMAIL_CHANNELS = { weekly: 'Email semanal do cabaz', drops: 'Email quando um produto do cabaz baixa' };

const DEFAULT_OFF = new Set(['push', 'near_shop']); // opt-in channels

function wants(db, userId, channel) {
  const row = db.prepare('SELECT enabled FROM notification_settings WHERE user_id = ? AND channel = ?').get(userId, channel);
  return row ? row.enabled === 1 : !DEFAULT_OFF.has(channel);
}

function setWant(db, userId, channel, enabled) {
  db.prepare(`INSERT INTO notification_settings (user_id, channel, enabled) VALUES (?, ?, ?)
    ON CONFLICT (user_id, channel) DO UPDATE SET enabled = excluded.enabled, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`)
    .run(userId, channel, enabled ? 1 : 0);
}

const sig = (secret, userId, channel) => crypto.createHmac('sha256', `unsubscribe:${secret}`).update(`${userId}:${channel}`).digest('base64url').slice(0, 32);

function unsubscribeUrl(appUrl, secret, userId, channel) {
  const base = String(appUrl || '').replace(/\/?$/, '/');
  return `${base}unsubscribe?u=${userId}&c=${channel}&s=${sig(secret, userId, channel)}`;
}

function checkUnsubscribe(secret, { u, c, s }) {
  const userId = Number(u);
  if (!Number.isInteger(userId) || !EMAIL_CHANNELS[c] || typeof s !== 'string') return null;
  const expected = sig(secret, userId, c);
  if (s.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return null;
  return { userId, channel: c };
}

module.exports = { wants, setWant, unsubscribeUrl, checkUnsubscribe, EMAIL_CHANNELS };
