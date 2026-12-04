// Sends the weekly email to every user with an address, at most once per ISO week.
const { basketCost } = require('../basket-cost');
const { buildWeeklyEmail } = require('./weekly');
const { sendMail } = require('../mail');
const { wants, unsubscribeUrl } = require('../settings');
const { isContributorUser } = require('../access');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function isoWeek(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const thursday = new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * 86400000);
  const jan4 = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((thursday - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

async function sendWeekly(db, { today, appUrl = process.env.APP_URL || '', send = sendMail, secret = process.env.COOKIE_SECRET || 'dev',
  wantsEmail = (userId, c) => wants(db, userId, c), eligible = (userId) => isContributorUser(db, userId), gapMs = 600 } = {}) {

  const week = isoWeek(today);
  const counts = { users: 0, sent: 0, nothing_to_compare: 0, already_sent: 0, not_sent: 0, opted_out: 0, not_contributor: 0 };
  for (const u of db.prepare('SELECT id, name, email FROM users WHERE email IS NOT NULL').all()) {
    counts.users += 1;
    if (!eligible(u.id)) { counts.not_contributor += 1; continue; }
    if (!wantsEmail(u.id, 'weekly')) { counts.opted_out += 1; continue; }
    if (db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND kind = 'weekly' AND key = ?").get(u.id, week)) { counts.already_sent += 1; continue; }
    const link = unsubscribeUrl(appUrl, secret, u.id, 'weekly');
    const mail = buildWeeklyEmail({ name: u.name, cost: basketCost(db, u.id, { today, community: true }), appUrl, footer: 'Recebes este email aos sábados.', unsubscribe: link });
    if (!mail) { counts.nothing_to_compare += 1; continue; }
    const r = await send({ to: u.email, ...mail, headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
    if (!r.sent) { counts.not_sent += 1; continue; }
    db.prepare("INSERT INTO email_log (user_id, kind, key) VALUES (?, 'weekly', ?)").run(u.id, week);
    counts.sent += 1;
    if (gapMs) await pause(gapMs); // stay well inside Resend's sending rate
  }
  return counts;
}

module.exports = { sendWeekly, isoWeek };
