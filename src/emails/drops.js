// Price drops on your usual basket: today's online price at least 10 % AND 0,20 € below its 30-day median at that chain.
// All drops of a day go in one email; at most one such email a day; a drop is not reported again unless it drops further.
const { usualBasket } = require('../basket');
const { median, addDays } = require('../../public/js/stats.mjs');
const { formatPrice, formatDay } = require('../../public/js/format.mjs');
const { sendMail } = require('../mail');
const { wants, unsubscribeUrl } = require('../settings');
const { isContributorUser } = require('../access');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function findDrops(db, userId, { today, minPct = 10, minCents = 20 } = {}) {
  const items = usualBasket(db, userId, { today });
  const drops = [];
  for (const i of items) {
    const todays = db.prepare('SELECT * FROM online_prices WHERE ean = ? AND day = ?').all(i.ean, today);
    for (const t of todays) {
      const past = db.prepare('SELECT price_cents FROM online_prices WHERE ean = ? AND chain = ? AND day >= ? AND day < ?')
        .pluck().all(i.ean, t.chain, addDays(today, -30), today);
      if (past.length < 7) continue; // not enough history to call it a drop
      const med = median(past);
      const gap = med - t.price_cents;
      if (gap < minCents || (gap / med) * 100 < minPct) continue;
      // already reported at this price or lower in the last 30 days → not news
      const told = db.prepare('SELECT MIN(price_cents) FROM drop_log WHERE user_id = ? AND ean = ? AND chain = ? AND day >= ?')
        .pluck().get(userId, i.ean, t.chain, addDays(today, -30));
      if (told !== null && told <= t.price_cents) continue;
      drops.push({ ean: i.ean, name: i.name, chain: t.chain, price_cents: t.price_cents, median_cents: med,
        pct: Math.round((gap / med) * 100), promo: !!t.promo, promo_until: t.promo_until || null });
    }
  }
  return drops.sort((a, b) => b.pct - a.pct);
}

function buildDropEmail({ name, drops, appUrl, footer = '', unsubscribe = '' }) {
  const line = (d) => `${d.name} no ${d.chain}: ${formatPrice(d.price_cents)} (era ${formatPrice(d.median_cents)}, −${d.pct}%)${d.promo ? ` · promoção${d.promo_until ? ` até ${formatDay(d.promo_until)}` : ''}` : ''}`;
  const subject = drops.length === 1
    ? `Baixou: ${drops[0].name} no ${drops[0].chain}, −${drops[0].pct}%`
    : `${drops.length} produtos do teu cabaz baixaram de preço`;
  const text = [`Olá ${name},`, '', drops.length === 1 ? 'Um produto do teu cabaz está mais barato hoje:' : `${drops.length} produtos do teu cabaz estão mais baratos hoje:`, '',
    ...drops.map((d) => `  ${line(d)}`), '', 'Comparado com o preço normal dos últimos 30 dias (preço online; confirma na prateleira).',
    `Abrir o Preços: ${appUrl}`, footer, unsubscribe ? `Deixar de receber: ${unsubscribe}` : ''].filter((l, k, a) => l !== '' || a[k - 1] !== '').join('\n');
  const html = `<!doctype html><html lang="pt-PT"><body style="margin:0;background:#f6f7f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1a1a1a">
<div style="max-width:520px;margin:0 auto;padding:24px 18px">
  <p style="margin:0 0 4px;color:#5f6661;font-size:13px">Preços · baixas de preço no teu cabaz</p>
  <h1 style="margin:0 0 14px;font-size:20px;line-height:1.35">${drops.length === 1 ? 'Um produto do teu cabaz baixou' : `${drops.length} produtos do teu cabaz baixaram`}</h1>
  <table style="width:100%;border-collapse:collapse;font-size:15px">${drops.map((d) => `<tr>
    <td style="padding:8px 0;border-bottom:1px solid #e6e8e7">${esc(d.name)}<br><span style="color:#5f6661;font-size:12px">${esc(d.chain)} · era ${formatPrice(d.median_cents)}${d.promo ? ` · <span style="color:#a3261a">promoção${d.promo_until ? ` até ${formatDay(d.promo_until)}` : ''}</span>` : ''}</span></td>
    <td style="padding:8px 0;border-bottom:1px solid #e6e8e7;text-align:right;white-space:nowrap"><strong>${formatPrice(d.price_cents)}</strong><br><span style="color:#0b7a3e;font-size:12px">−${d.pct}%</span></td></tr>`).join('')}</table>
  <p style="margin:12px 0 0;color:#5f6661;font-size:12px">Comparado com o preço normal dos últimos 30 dias. Preço online; confirma na prateleira.</p>
  <p style="margin:20px 0 0"><a href="${esc(appUrl)}" style="display:inline-block;background:#0b7a3e;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px">Abrir o Preços</a></p>
  <p style="margin:18px 0 0;color:#5f6661;font-size:12px">${esc(footer)}${unsubscribe ? ` <a href="${esc(unsubscribe)}" style="color:#5f6661">Deixar de receber</a>` : ''}</p>
</div></body></html>`;
  return { subject, text, html };
}

async function sendDrops(db, { today, appUrl = process.env.APP_URL || '', send = sendMail, secret = process.env.COOKIE_SECRET || 'dev',
  wantsEmail = (userId, c) => wants(db, userId, c), eligible = (userId) => isContributorUser(db, userId), gapMs = 600 } = {}) {

  const counts = { users: 0, sent: 0, no_drops: 0, already_today: 0, not_sent: 0, opted_out: 0, not_contributor: 0 };
  for (const u of db.prepare('SELECT id, name, email FROM users WHERE email IS NOT NULL').all()) {
    counts.users += 1;
    if (!eligible(u.id)) { counts.not_contributor += 1; continue; }
    if (!wantsEmail(u.id, 'drops')) { counts.opted_out += 1; continue; }
    if (db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND kind = 'drops' AND key = ?").get(u.id, today)) { counts.already_today += 1; continue; }
    const drops = findDrops(db, u.id, { today });
    if (!drops.length) { counts.no_drops += 1; continue; }
    const link = unsubscribeUrl(appUrl, secret, u.id, 'drops');
    const r = await send({ to: u.email, ...buildDropEmail({ name: u.name, drops, appUrl, footer: 'No máximo um email destes por dia.', unsubscribe: link }), headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
    if (!r.sent) { counts.not_sent += 1; continue; }
    db.transaction(() => {
      db.prepare("INSERT INTO email_log (user_id, kind, key) VALUES (?, 'drops', ?)").run(u.id, today);
      for (const d of drops) db.prepare('INSERT OR REPLACE INTO drop_log (user_id, ean, chain, price_cents, day) VALUES (?, ?, ?, ?, ?)').run(u.id, d.ean, d.chain, d.price_cents, today);
    })();
    counts.sent += 1;
    if (gapMs) await pause(gapMs);
  }
  return counts;
}

module.exports = { findDrops, buildDropEmail, sendDrops };
