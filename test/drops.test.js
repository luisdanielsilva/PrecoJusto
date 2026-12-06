// Price drops on your basket, from your prices and verified community prices (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { findDrops, sendDrops, buildDropEmail } = require('../src/emails/drops');

const day = (base, n) => new Date(new Date(`${base}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const T = '2026-12-04';

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  const { db } = ctx;
  db.prepare("UPDATE users SET email = 'ana@example.com', tailscale_login = 'a@x' WHERE id = 1").run();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c1', 'Continente', 'Continente Nova Arcada', 41.5, -8.4), ('p1', 'Pingo Doce', 'Pingo Doce Nogueira', 41.5, -8.4)").run();
  for (const [ean, name] of [['1000000000001', 'Leite'], ['1000000000002', 'Azeite'], ['1000000000003', 'Pão']]) db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, name);
  let n = 0;
  ctx.buy = (user, ean, cents, d, { store = 'c1', status = 'pending' } = {}) => db.prepare('INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(`d-${++n}-xxxxxxxx`, user, ean, store, cents, d, status);
  // Ana's basket: each bought twice before; she last paid Leite 1,00 €, Azeite 8,00 €, Pão 2,00 €.
  for (const [ean, cents] of [['1000000000001', 100], ['1000000000002', 800], ['1000000000003', 200]]) { ctx.buy(1, ean, cents, day(T, -20)); ctx.buy(1, ean, cents, day(T, -10)); }
  return ctx;
}

test('the threshold: at least 5 % AND at least 0,10 € below the last price you paid', async (t) => {
  const { db, buy } = await setup(t);
  buy(2, '1000000000001', 92, T, { status: 'verified' });             // −8 %, −0,08 € → not enough euros
  buy(2, '1000000000002', 770, T, { status: 'verified' });            // −3,75 %, −0,30 € → not enough %
  buy(2, '1000000000003', 170, day(T, -1), { store: 'p1', status: 'verified' }); // −15 %, −0,30 € → a drop
  const d = findDrops(db, 1, { today: T });
  assert.deepStrictEqual(d.map((x) => [x.name, x.chain, x.price_cents, x.was_cents, x.pct, x.mine]), [['Pão', 'Pingo Doce', 170, 200, 15, false]]);
});

test("someone else's unverified price is not a drop; your own lower price is, with the shop's name", async (t) => {
  const { db, buy } = await setup(t);
  buy(2, '1000000000002', 600, T); // Rui's, pending
  assert.deepStrictEqual(findDrops(db, 1, { today: T }), []);
  buy(1, '1000000000002', 650, T, { store: 'p1' });
  assert.deepStrictEqual(findDrops(db, 1, { today: T }).map((x) => [x.chain, x.mine, x.pct]), [['Pingo Doce Nogueira', true, 19]]);
});

test('one email a day with all drops; the same drop is not reported again, a further drop is', async (t) => {
  const { db, buy } = await setup(t);
  buy(2, '1000000000001', 80, T, { status: 'verified' });
  buy(2, '1000000000003', 170, T, { status: 'verified' });
  const outbox = [];
  const send = async (m) => { outbox.push(m); return { sent: true }; };
  assert.strictEqual((await sendDrops(db, { today: T, send, gapMs: 0 })).sent, 1);
  assert.match(outbox[0].subject, /2 produtos do teu cabaz baixaram/);
  assert.strictEqual((await sendDrops(db, { today: T, send, gapMs: 0 })).already_today, 1, 'at most one a day');
  const T2 = day(T, 1); // the same prices are still in the window: not news
  assert.strictEqual((await sendDrops(db, { today: T2, send, gapMs: 0 })).no_drops, 1);
  const T3 = day(T, 2);
  buy(2, '1000000000001', 70, T3, { status: 'verified' }); // Leite drops further
  await sendDrops(db, { today: T3, send, gapMs: 0 });
  assert.strictEqual(outbox.length, 2);
  assert.match(outbox[1].subject, /Baixou: Leite no Continente, −30%/);
});

test('the email names product, where, the new price and what you paid', () => {
  const m = buildDropEmail({ name: 'Ana', appUrl: 'https://x', drops: [{ name: 'Pão', chain: 'Continente', price_cents: 170, was_cents: 200, pct: 15, mine: false }] });
  assert.match(m.subject, /Baixou: Pão no Continente, −15%/);
  assert.match(m.text, /Pão no Continente: 1,70\s€ \(pagaste 2,00\s€, −15%\) · preço da comunidade/);
  assert.match(m.text, /Comparado com o último preço que pagaste/);
  assert.doesNotMatch(m.text + m.html, /online/i);
});
