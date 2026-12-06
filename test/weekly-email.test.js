// The weekly basket email, from your prices and verified community prices (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { sendWeekly, isoWeek } = require('../src/emails/send-weekly');
const { buildWeeklyEmail, weeklyBasket } = require('../src/emails/weekly');

const TODAY = '2026-12-05';
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const { db } = ctx;
  db.prepare("UPDATE users SET email = 'ana@example.com', tailscale_login = 'a@x' WHERE id = 1").run();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c1', 'Continente', 'Continente Nova Arcada', 41.5, -8.4), ('l1', 'Lidl', 'Lidl Braga', 41.5, -8.4)").run();
  let n = 0;
  const buy = (user, ean, cents, d, store = 'c1', status = 'pending') => db.prepare('INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(`w-${++n}-xxxxxxxx`, user, ean, store, cents, d, status);
  db.prepare("INSERT INTO products (ean, name, quantity) VALUES ('1000000000001', 'Azeite', '750 ml'), ('1000000000002', 'Leite', '1 L')").run();
  buy(1, '1000000000001', 799, '2026-11-20'); buy(1, '1000000000001', 849, '2026-12-01'); // Azeite: cheapest yours 7,99 €, latest 8,49 €
  buy(1, '1000000000002', 95, '2026-11-20'); buy(1, '1000000000002', 95, '2026-12-01');   // Leite: at target
  buy(2, '1000000000001', 649, '2026-12-03', 'l1', 'verified');                         // Rui at Lidl, verified: the target
  return { ...ctx, buy };
}

test('content: totals at your latest vs target prices, where to save (community = chain only), each item, plain text and HTML', async (t) => {
  const { db } = await setup(t);
  const mail = buildWeeklyEmail({ name: 'Ana', basket: weeklyBasket(db, 1, { today: TODAY }), appUrl: 'https://precos.example' });
  assert.match(mail.subject, /podias poupar 2,00\s€ nos 2 produtos/);
  assert.match(mail.text, /^Olá Ana,\n\nO teu cabaz tem 2 produtos/);
  assert.match(mail.text, /custa 9,44\s€; ao preço-alvo \(o mais barato encontrado\) custaria 7,44\s€/);
  assert.match(mail.text, /Azeite 750 ml: pagaste 8,49\s€, alvo 6,49\s€ \(Lidl \(comunidade\)\)/);
  assert.match(mail.text, /Leite 1 L: 0,95\s€ · Continente 0,95\s€/);
  assert.doesNotMatch(mail.text + mail.html, /online|Lidl Braga|Rui/);
  assert.match(mail.html, /<html lang="pt-PT">/);
  assert.match(mail.html, /href="https:\/\/precos\.example"/);
});

test('not sent when nothing is priced; sent once per week', async (t) => {
  const { db } = await setup(t);
  const outbox = [];
  const send = async (m) => { outbox.push(m); return { sent: true }; };
  let c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.deepStrictEqual([c.users, c.sent], [1, 1]);
  c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.strictEqual(c.already_sent, 1);
  db.prepare('DELETE FROM purchases').run();
  db.prepare('DELETE FROM email_log').run();
  c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.strictEqual(c.nothing_to_compare, 1);
  assert.strictEqual(outbox.length, 1);
});

test('a failed send is not logged, so the next run tries again', async (t) => {
  const { db } = await setup(t);
  const c = await sendWeekly(db, { today: TODAY, send: async () => ({ sent: false, reason: 'not configured' }), gapMs: 0 });
  assert.strictEqual(c.not_sent, 1);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM email_log').pluck().get(), 0);
});

test('ISO weeks, including across the new year', () => {
  assert.strictEqual(isoWeek('2026-12-05'), '2026-W49');
  assert.strictEqual(isoWeek('2026-12-31'), '2026-W53');
  assert.strictEqual(isoWeek('2027-01-01'), '2026-W53');
  assert.strictEqual(isoWeek('2027-01-04'), '2027-W01');
});

test('#91: a member who is not a contributor gets no basket email; a recent contributor does', async (t) => {
  const { db } = await setup(t);
  db.prepare('UPDATE users SET tailscale_login = NULL, last_contribution = NULL WHERE id = 1').run();
  const send = async () => ({ sent: true });
  let c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.strictEqual(c.not_contributor, 1);
  db.prepare('UPDATE users SET last_contribution = ? WHERE id = 1').run(new Date().toISOString());
  c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.strictEqual(c.sent, 1);
});
