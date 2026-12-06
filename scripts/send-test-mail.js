#!/usr/bin/env node
// usage: node --env-file=.env scripts/send-test-mail.js <user id> [plain|weekly|drops]
//   plain  (default) a short test email
//   weekly the Saturday basket email; drops  the "a product in your basket dropped" email.
// weekly/drops use the person's real data when there is any; otherwise an EXAMPLE with made-up prices, marked as such
// in the subject and the text. A test is never logged, so the real Saturday / daily emails still go out as usual.
const { openDb, migrate } = require('../src/db');
const { sendMail } = require('../src/mail');
const { basketCost } = require('../src/basket-cost');
const { buildWeeklyEmail } = require('../src/emails/weekly');
const { findDrops, buildDropEmail } = require('../src/emails/drops');
const { todayLisbon } = require('../public/js/format.mjs');

// Made-up numbers in the shapes the two emails take, for when there are no real prices to compare yet.
const SAMPLE_COST = {
  items: 5, common_items: 4,
  cheapest: { chain: 'Lidl', saves_cents: 312, vs: 'Continente' },
  chains: [
    { chain: 'Lidl', comparable: true, common_total_cents: 1846, promos: 1, missing: [] },
    { chain: 'Pingo Doce', comparable: true, common_total_cents: 2011, promos: 0, missing: [] },
    { chain: 'Continente', comparable: true, common_total_cents: 2158, promos: 2, missing: [{ name: 'Café Delta 250 g' }] },
  ],
  per_item: [
    { name: 'Azeite Gallo 750 ml', prices: { Lidl: 649, Continente: 849, 'Pingo Doce': 799 } },
    { name: 'Leite Mimosa 1 L', prices: { Lidl: 89, Continente: 95, 'Pingo Doce': 92 } },
    { name: 'Arroz Cigala 1 kg', prices: { Lidl: 189, Continente: 179, 'Pingo Doce': 185 } },
  ],
};
const SAMPLE_DROPS = [
  { ean: '1', name: 'Azeite Gallo 750 ml', chain: 'Continente', price_cents: 599, median_cents: 849, pct: 29, promo: true, promo_until: null },
  { ean: '2', name: 'Café Delta 250 g', chain: 'Pingo Doce', price_cents: 329, median_cents: 389, pct: 15, promo: false },
];

(async () => {
  const [id, kind = 'plain'] = process.argv.slice(2);
  const db = openDb();
  migrate(db);
  const u = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(Number(id));
  if (!u || !u.email) { console.error('unknown user, or no email'); process.exit(2); }
  const appUrl = process.env.APP_URL || '';
  const today = todayLisbon();
  const example = (mail) => ({ ...mail, subject: `[teste · exemplo] ${mail.subject}`,
    text: `EXEMPLO com preços inventados: ainda não há preços para comparar.\n\n${mail.text}`,
    html: mail.html.replace('<div style="max-width:520px;margin:0 auto;padding:24px 18px">', '<div style="max-width:520px;margin:0 auto;padding:24px 18px"><p style="margin:0 0 12px;padding:8px 10px;background:#fff4d6;border-radius:8px;font-size:13px">EXEMPLO com preços inventados: ainda não há preços para comparar.</p>') });
  const test = (mail) => ({ ...mail, subject: `[teste] ${mail.subject}` });
  let mail;
  let real = true;
  if (kind === 'weekly') {
    const footer = 'Recebes este email aos sábados.';
    mail = buildWeeklyEmail({ name: u.name, cost: basketCost(db, u.id, { today, community: true }), appUrl, footer });
    if (!mail) { real = false; mail = buildWeeklyEmail({ name: u.name, cost: SAMPLE_COST, appUrl, footer }); }
  } else if (kind === 'drops') {
    const drops = findDrops(db, u.id, { today });
    if (!drops.length) real = false;
    mail = buildDropEmail({ name: u.name, drops: drops.length ? drops : SAMPLE_DROPS, appUrl, footer: 'No máximo um email destes por dia.' });
  } else if (kind === 'plain') {
    mail = {
      subject: 'Preços: email de teste',
      text: `Olá ${u.name},\n\nSe estás a ler isto, o Preços já consegue enviar-te emails.\n\n— Preços`,
      html: `<p>Olá ${u.name},</p><p>Se estás a ler isto, o Preços já consegue enviar-te emails.</p><p>— Preços</p>`,
    };
  } else { console.error('kind must be plain, weekly or drops'); process.exit(2); }
  db.close();
  if (kind !== 'plain') mail = real ? test(mail) : example(mail);
  const r = await sendMail({ to: u.email, ...mail });
  console.log(r.sent ? `sent ${kind} (${real ? 'real data' : 'example'}) to user ${u.id} (${r.id})` : `NOT sent: ${r.reason}`);
  process.exit(r.sent ? 0 : 1);
})();
