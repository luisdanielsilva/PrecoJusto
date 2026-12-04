// Web push (VAPID). Works for an iPhone web app added to the home screen (iOS 16.4+), over HTTPS.
const webpush = require('web-push');

function pushConfigured(env = process.env) {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

function saveSubscription(db, userId, sub) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return false;
  db.prepare(`INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)
    ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
    .run(sub.endpoint.slice(0, 1000), userId, String(sub.keys.p256dh).slice(0, 200), String(sub.keys.auth).slice(0, 100));
  return true;
}

// Sends to every subscription of a user. Gone subscriptions (404/410) are removed. → { sent, removed, failed }
async function pushToUser(db, userId, payload, { send = webpush.sendNotification, env = process.env } = {}) {
  const counts = { sent: 0, removed: 0, failed: 0 };
  if (!pushConfigured(env) && send === webpush.sendNotification) return { ...counts, reason: 'push not configured (VAPID keys)' };
  if (send === webpush.sendNotification) webpush.setVapidDetails(env.VAPID_SUBJECT || 'https://github.com/luisdanielsilva/PrecoJusto', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  for (const s of db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId)) {
    try {
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'normal' });
      db.prepare("UPDATE push_subscriptions SET last_ok = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE endpoint = ?").run(s.endpoint);
      counts.sent += 1;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(s.endpoint);
        counts.removed += 1;
      } else counts.failed += 1;
    }
  }
  return counts;
}

module.exports = { pushConfigured, saveSubscription, pushToUser };
