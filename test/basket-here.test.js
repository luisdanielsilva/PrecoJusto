const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { setBasketItem } = require('../src/basket');
const { basketHere } = require('../src/basket-here');

const { todayLisbon } = require('../public/js/format.mjs');
const T = todayLisbon(); // the route uses the real today: online prices count only from today or yesterday
test('cheaper here vs cheaper elsewhere, biggest gaps first; equal or one-chain items left out', async (t) => {
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const P = [['1000000000001', 'Leite', 89, 99], ['1000000000002', 'Pão', 129, 119], ['1000000000003', 'Azeite', 749, 829],
    ['1000000000004', 'Café', 399, null], ['1000000000005', 'Sal', 50, 50], ['1000000000006', 'Arroz', 150, 120]];
  for (const [ean, name, c, p] of P) {
    db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, name);
    setBasketItem(db, 1, ean, 'add');
    db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Continente', ?, ?, 't')").run(ean, T, c);
    if (p) db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', ?, ?, 't')").run(ean, T, p);
  }
  const r = basketHere(db, 1, 'Continente', { today: T });
  assert.deepStrictEqual(r.cheaper_here.map((i) => i.name), ['Azeite', 'Leite']);
  assert.deepStrictEqual(r.cheaper_elsewhere.map((i) => [i.name, i.other_chain]), [['Arroz', 'Pingo Doce'], ['Pão', 'Pingo Doce']]);
  const api = await (await get('/api/basket/here?chain=Pingo%20Doce', { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.deepStrictEqual(api.cheaper_here.map((i) => i.name), ['Arroz', 'Pão']);
  assert.strictEqual((await get('/api/basket/here', { headers: { 'Tailscale-User-Login': 'a@x' } })).status, 400);
});
