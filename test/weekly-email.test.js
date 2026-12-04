const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { setBasketItem } = require('../src/basket');
const { sendWeekly, isoWeek } = require('../src/emails/send-weekly');
const { buildWeeklyEmail } = require('../src/emails/weekly');
const { basketCost } = require('../src/basket-cost');

const TODAY = '2026-12-05';
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const { db } = ctx;
  db.prepare("UPDATE users SET email = 'ana@example.com', tailscale_login = 'a@x' WHERE id = 1").run();
  const P = [['1000000000001', 'Leite', 89, 99], ['1000000000002', 'Pão', 129, 119], ['1000000000003', 'Azeite', 749, 829], ['1000000000004', 'Café', 399, null], ['1000000000005', 'Iogurte', 149, 135]];
  for (const [ean, name, c, p] of P) {
    db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, name);
    setBasketItem(db, 1, ean, 'add');
    db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Continente', ?, ?, 'tracker')").run(ean, TODAY, c);
    if (p) db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', ?, ?, 'tracker')").run(ean, TODAY, p);
  }
  return ctx;
}

test('content: cheapest chain and saving, per-chain totals, the biggest differences, missing items, plain text and HTML', async (t) => {
  const { db } = await setup(t);
  const mail = buildWeeklyEmail({ name: 'Ana', cost: basketCost(db, 1, { today: TODAY }), appUrl: 'https://precos.example' });
  // common items: Leite, Pão, Azeite, Iogurte → Continente 11,16 €, Pingo Doce 11,82 € → 0,66 € less
  assert.match(mail.subject, /0,66\s€ mais barato no Continente/);
  assert.match(mail.text, /Continente\s+11,16\s€/);
  assert.match(mail.text, /Pingo Doce\s+11,82\s€/);
  assert.match(mail.text, /Onde a diferença é maior:\n {2}Azeite: 0,80\s€ mais barato no Continente \(Continente 7,49\s€, Pingo Doce 8,29\s€\)/);
  assert.match(mail.text, /^Olá Ana,\n\nEsta semana/);
  assert.match(mail.text, /Sem preço online: Café \(Pingo Doce\)/);
  assert.match(mail.text, /confirma na prateleira/);
  assert.match(mail.html, /<html lang="pt-PT">/);
  assert.match(mail.html, /href="https:\/\/precos\.example"/);
});

test('not sent when nothing can be compared; sent once per week; only to users with an address', async (t) => {
  const { db } = await setup(t);
  const outbox = [];
  const send = async (m) => { outbox.push(m); return { sent: true }; };
  let c = await sendWeekly(db, { today: TODAY, send });
  assert.deepStrictEqual([c.users, c.sent], [1, 1]);
  c = await sendWeekly(db, { today: TODAY, send });
  assert.strictEqual(c.already_sent, 1);
  assert.strictEqual(outbox.length, 1);
  db.prepare("DELETE FROM online_prices WHERE chain = 'Pingo Doce'").run();
  db.prepare('DELETE FROM email_log').run();
  c = await sendWeekly(db, { today: TODAY, send });
  assert.strictEqual(c.nothing_to_compare, 1);
  assert.strictEqual(outbox.length, 1);
});

test('a failed send is not logged, so the next run tries again', async (t) => {
  const { db } = await setup(t);
  const c = await sendWeekly(db, { today: TODAY, send: async () => ({ sent: false, reason: 'not configured' }) });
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
  db.prepare("UPDATE users SET tailscale_login = NULL, last_contribution = NULL WHERE id = 1").run();
  const send = async () => ({ sent: true });
  let c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.strictEqual(c.not_contributor, 1);
  db.prepare('UPDATE users SET last_contribution = ? WHERE id = 1').run(new Date().toISOString());
  c = await sendWeekly(db, { today: TODAY, send, gapMs: 0 });
  assert.strictEqual(c.sent, 1);
});
