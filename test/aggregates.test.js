const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { weeklyMedians } = require('../src/aggregates');

test('weekly median of verified prices per chain and city; flagged and pending excluded', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare(`INSERT INTO stores (id, chain, name, city, lat, lon) VALUES
    ('l1', 'Lidl', 'Lidl 1', NULL, 41.5, -8.4), ('l2', 'Lidl', 'Lidl 2', 'Braga', 41.6, -8.4), ('p1', 'Pingo Doce', 'PD', 'Braga', 41.5, -8.4), ('g1', 'Lidl', 'Lidl G', 'Guimarães', 41.4, -8.3)`).run();
  db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  let n = 0;
  const add = (store, cents, day, status = 'verified') => db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status)
    VALUES (?, 1, '5000112637922', ?, ?, ?, ?)`).run(`ag-${++n}-xxxxxxxx`, store, cents, day, status);
  add('l1', 100, '2026-11-30'); add('l2', 110, '2026-12-01'); add('l1', 104, '2026-12-02');  // Lidl Braga W49: 100,104,110 → 104
  add('l1', 999, '2026-12-02', 'flagged'); add('l2', 1, '2026-12-03', 'pending');           // excluded
  add('p1', 120, '2026-12-01');                                                              // Pingo Doce W49
  add('g1', 95, '2026-12-01');                                                               // Guimarães
  add('l1', 98, '2026-12-08');                                                               // Lidl W50
  const all = weeklyMedians(db, { ean: '5000112637922', city: 'Braga' });
  assert.deepStrictEqual(all.map((r) => [r.week, r.chain, r.median_cents, r.n]),
    [['2026-W49', 'Lidl', 104, 3], ['2026-W49', 'Pingo Doce', 120, 1], ['2026-W50', 'Lidl', 98, 1]]);
  assert.deepStrictEqual(weeklyMedians(db, { ean: '5000112637922', chain: 'Lidl', city: 'Guimarães' }).map((r) => r.median_cents), [95]);
});
