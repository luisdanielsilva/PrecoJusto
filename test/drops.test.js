const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { setBasketItem } = require('../src/basket');
const { findDrops, sendDrops, buildDropEmail } = require('../src/emails/drops');

const day = (base, n) => new Date(new Date(`${base}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const T = '2026-12-04';

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }] });
  ctx.db.prepare("UPDATE users SET email = 'ana@example.com', tailscale_login = 'a@x'").run();
  for (const [ean, name] of [['1000000000001', 'Leite'], ['1000000000002', 'Azeite'], ['1000000000003', 'Pão']]) {
    ctx.db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, name);
    setBasketItem(ctx.db, 1, ean, 'add');
  }
  ctx.history = (ean, chain, cents) => { for (let n = 1; n <= 30; n++) ctx.db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, ?, ?, ?, 'tracker')").run(ean, chain, day(T, -n), cents); };
  ctx.today = (ean, chain, cents, d = T, promo = 0) => ctx.db.prepare("INSERT OR REPLACE INTO online_prices (ean, chain, day, price_cents, promo, promo_until, source) VALUES (?, ?, ?, ?, ?, ?, 'tracker')").run(ean, chain, d, cents, promo, promo ? day(d, 3) : null);
  return ctx;
}

test('the threshold: at least 10 % AND at least 0,20 € below the 30-day median', async (t) => {
  const { db, history, today } = await setup(t);
  history('1000000000001', 'Pingo Doce', 100); today('1000000000001', 'Pingo Doce', 85);     // −15 %, −0,15 € → not enough euros
  history('1000000000002', 'Pingo Doce', 800); today('1000000000002', 'Pingo Doce', 760);    // −5 %, −0,40 € → not enough %
  history('1000000000003', 'Continente', 200); today('1000000000003', 'Continente', 170, T, 1); // −15 %, −0,30 € → a drop
  const d = findDrops(db, 1, { today: T });
  assert.deepStrictEqual(d.map((x) => [x.name, x.pct, x.promo, x.promo_until]), [['Pão', 15, true, '2026-12-07']]);
});

test('one email a day with all drops; the same drop is not reported again, a further drop is', async (t) => {
  const { db, history, today } = await setup(t);
  history('1000000000001', 'Pingo Doce', 200); today('1000000000001', 'Pingo Doce', 150);
  history('1000000000003', 'Continente', 200); today('1000000000003', 'Continente', 170);
  const outbox = [];
  const send = async (m) => { outbox.push(m); return { sent: true }; };
  assert.strictEqual((await sendDrops(db, { today: T, send })).sent, 1);
  assert.match(outbox[0].subject, /2 produtos do teu cabaz baixaram/);
  assert.strictEqual((await sendDrops(db, { today: T, send })).already_today, 1, 'at most one a day');
  // next day: same prices → not news
  const T2 = day(T, 1);
  today('1000000000001', 'Pingo Doce', 150, T2); today('1000000000003', 'Continente', 170, T2);
  assert.strictEqual((await sendDrops(db, { today: T2, send })).no_drops, 1);
  // the day after: Leite drops further → reported
  const T3 = day(T, 2);
  today('1000000000001', 'Pingo Doce', 120, T3);
  await sendDrops(db, { today: T3, send });
  assert.strictEqual(outbox.length, 2);
  assert.match(outbox[1].subject, /Baixou: Leite no Pingo Doce/);
});

test('not enough history (fewer than 7 days) is never a drop', async (t) => {
  const { db, today } = await setup(t);
  for (let n = 1; n <= 5; n++) db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('1000000000001', 'Pingo Doce', ?, 300, 't')").run(day(T, -n));
  today('1000000000001', 'Pingo Doce', 100);
  assert.deepStrictEqual(findDrops(db, 1, { today: T }), []);
});

test('the email text names product, chain, new and usual price, and the promotion end', () => {
  const m = buildDropEmail({ name: 'Ana', appUrl: 'https://x', drops: [{ name: 'Pão', chain: 'Continente', price_cents: 170, median_cents: 200, pct: 15, promo: true, promo_until: '2026-12-07' }] });
  assert.match(m.subject, /Baixou: Pão no Continente, −15%/);
  assert.match(m.text, /Pão no Continente: 1,70\s€ \(era 2,00\s€, −15%\) · promoção até 07\/12\/26/);
});
