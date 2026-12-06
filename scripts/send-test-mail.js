#!/usr/bin/env node
// usage: node --env-file=.env scripts/send-test-mail.js <user id> [plain|weekly|drops]
//   plain  (default) a short test email
//   weekly the Saturday basket email; drops  the "a product in your basket dropped" email.
// weekly/drops use the person's real data when there is any; otherwise an EXAMPLE with made-up prices, marked as such
// in the subject and the text. A test is never logged, so the real Saturday / daily emails still go out as usual.
const { openDb, migrate } = require('../src/db');
const { sendMail } = require('../src/mail');
const { buildWeeklyEmail, weeklyBasket } = require('../src/emails/weekly');
const { findDrops, buildDropEmail } = require('../src/emails/drops');
const { todayLisbon } = require('../public/js/format.mjs');

// Made-up numbers in the shapes the two emails take, for when there is nothing real to show yet.
const item = (name, recent, target, chains) => ({ name, recent: { price_cents: recent }, target, chains, diff_cents: recent - target.price_cents });
const SAMPLE_BASKET = {
  items: [
    item('Azeite Gallo', 849, { price_cents: 649, source: 'community', chain: 'Lidl' }, [{ chain: 'Lidl', price_cents: 649 }, { chain: 'Continente', price_cents: 849 }]),
    item('Leite Mimosa 1 L', 95, { price_cents: 89, source: 'mine', store: 'Pingo Doce Nogueira', day: '2026-11-28' }, [{ chain: 'Pingo Doce', price_cents: 89 }, { chain: 'Continente', price_cents: 95 }]),
    item('Café Delta 250 g', 329, { price_cents: 329, source: 'mine', store: 'Continente Nova Arcada', day: '2026-12-05' }, [{ chain: 'Continente', price_cents: 329 }]),
  ],
};
SAMPLE_BASKET.totals = { items: 3, recent_cents: 1273, target_cents: 1067, diff_cents: 206 };
const SAMPLE_DROPS = [
  { ean: '1', name: 'Azeite Gallo 750 ml', chain: 'Continente', price_cents: 599, was_cents: 849, pct: 29, mine: false },
  { ean: '2', name: 'Café Delta 250 g', chain: 'Pingo Doce Nogueira', price_cents: 299, was_cents: 329, pct: 9, mine: true },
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
    mail = buildWeeklyEmail({ name: u.name, basket: weeklyBasket(db, u.id, { today }), appUrl, footer });
    if (!mail) { real = false; mail = buildWeeklyEmail({ name: u.name, basket: SAMPLE_BASKET, appUrl, footer }); }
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
