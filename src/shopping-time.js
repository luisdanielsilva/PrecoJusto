// "Usual shopping time": learned only from purchases saved inside a store, as (weekday, minute of day) in Lisbon time.
const { basketCost } = require('./basket-cost');
const { pushToUser } = require('./push');
const { wants } = require('./settings');
const { formatPrice } = require('../public/js/format.mjs');

const lisbon = (iso) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday, minutes: Number(parts.hour) * 60 + Number(parts.minute), day: `${parts.year}-${parts.month}-${parts.day}` };
};

// → { weekday: 'Sat', minutes } or null. Needs ≥ 4 trips (distinct days); takes the most frequent weekday and
// the median start time of trips on that weekday (a trip starts at its first in-store purchase).
function learnShoppingTime(db, userId, { minTrips = 4 } = {}) {
  const rows = db.prepare('SELECT created_at FROM purchases WHERE user_id = ? AND in_store = 1 AND deleted_at IS NULL ORDER BY created_at').pluck().all(userId);
  const trips = new Map();
  for (const iso of rows) { const l = lisbon(iso); if (!trips.has(l.day)) trips.set(l.day, l); }
  if (trips.size < minTrips) return null;
  const byDay = new Map();
  for (const t of trips.values()) { if (!byDay.has(t.weekday)) byDay.set(t.weekday, []); byDay.get(t.weekday).push(t.minutes); }
  const [weekday, mins] = [...byDay].sort((a, b) => b[1].length - a[1].length)[0];
  if (mins.length < 2) return null; // no weekday repeats yet
  const s = [...mins].sort((a, b) => a - b);
  return { weekday, minutes: s[Math.floor(s.length / 2)], trips: trips.size };
}

const inQuiet = (minutes, from, to) => {
  if (!from || !to) return false;
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const a = m(from); const b = m(to);
  return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
};

// Run every 15 minutes: 30 minutes before the usual time (±7 min window), one push a day at most.
async function sendShoppingPushes(db, { now = new Date(), push = pushToUser } = {}) {
  const here = lisbon(now.toISOString());
  const counts = { candidates: 0, sent: 0 };
  for (const { user_id: userId } of db.prepare('SELECT DISTINCT user_id FROM push_subscriptions').all()) {
    if (!wants(db, userId, 'push')) continue;
    const t = learnShoppingTime(db, userId);
    if (!t || t.weekday !== here.weekday) continue;
    const target = t.minutes - 30;
    if (Math.abs(here.minutes - target) > 7) continue;
    const q = db.prepare("SELECT quiet_from, quiet_to FROM notification_settings WHERE user_id = ? AND channel = 'push'").get(userId) || {};
    if (inQuiet(here.minutes, q.quiet_from, q.quiet_to)) continue;
    if (db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND kind = 'push_shop' AND key = ?").get(userId, here.day)) continue;
    counts.candidates += 1;
    const cost = basketCost(db, userId, { today: here.day, community: true });
    if (!cost.cheapest) continue;
    const r = await push(db, userId, { title: 'Antes das compras', tag: 'shop-time', url: './#/cabaz',
      body: `Hoje o teu cabaz está mais barato no ${cost.cheapest.chain}: menos ${formatPrice(cost.cheapest.saves_cents)} do que no ${cost.cheapest.vs}.` });
    if (r.sent) {
      db.prepare("INSERT INTO email_log (user_id, kind, key) VALUES (?, 'push_shop', ?)").run(userId, here.day);
      counts.sent += 1;
    }
  }
  return counts;
}

module.exports = { learnShoppingTime, sendShoppingPushes, inQuiet, lisbon };
