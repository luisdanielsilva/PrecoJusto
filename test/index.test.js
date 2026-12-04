const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { basketIndex, prevMonth } = require('../src/basket-index');

test('monthly cost per chain from verified medians; change vs last month; incomplete months marked, not hidden', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare("INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('l','Lidl','L','Braga',41.5,-8.4), ('c','Continente','C','Braga',41.5,-8.4)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('1000000000001'), ('1000000000002')").run();
  db.prepare("INSERT INTO baskets (city, name, items, status) VALUES ('Braga', 'Cabaz Braga', ?, 'approved')").run(JSON.stringify([{ ean: '1000000000001', qty: 2 }, { ean: '1000000000002', qty: 1 }]));
  let n = 0;
  const v = (ean, store, cents, day, status = 'verified') => db.prepare('INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, 1, ?, ?, ?, ?, ?)').run(`ix-${++n}-xxxxxxxx`, ean, store, cents, day, status);
  // November: Lidl 2×100 + 300 = 500
  v('1000000000001', 'l', 100, '2026-11-10'); v('1000000000002', 'l', 300, '2026-11-12');
  // December: Lidl leite median(100,110,120)=110 → 2×110 + 310 = 530 (+6 %); Continente has no item 2 → incomplete
  v('1000000000001', 'l', 100, '2026-12-01'); v('1000000000001', 'l', 120, '2026-12-02'); v('1000000000001', 'l', 110, '2026-12-03');
  v('1000000000002', 'l', 310, '2026-12-02'); v('1000000000001', 'c', 90, '2026-12-02'); v('1000000000002', 'c', 9999, '2026-12-02', 'flagged');
  const r = basketIndex(db, { month: '2026-12' });
  assert.deepStrictEqual(r.chains.map((c) => [c.chain, c.cost_cents, c.complete, c.change_pct, c.missing]),
    [['Lidl', 530, true, 6, []], ['Continente', 180, false, null, ['1000000000002']]]);
  assert.strictEqual(prevMonth('2027-01'), '2026-12');
  db.prepare("UPDATE baskets SET status = 'proposed'").run();
  assert.strictEqual(basketIndex(db, { month: '2026-12' }), null, 'no approved basket → no index');
});
