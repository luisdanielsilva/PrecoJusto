const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { gapReport, daysBack } = require('../src/tracker/gaps');

test('days back, across a month end', () => {
  assert.deepStrictEqual(daysBack('2026-12-02', 4), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
});

test('lists the missing days per matched link; complete only when none are missing', async (t) => {
  const { db } = await startApp(t);
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite'), ('1000000000002', 'Pão')").run();
  db.prepare("INSERT INTO chain_links (ean, chain, status, pid, url) VALUES ('1000000000001', 'Pingo Doce', 'matched', '1', 'u'), ('1000000000002', 'Pingo Doce', 'matched', '2', 'u')").run();
  const add = db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', ?, 100, 'tracker')");
  for (const d of daysBack('2026-12-07', 7)) { add.run('1000000000001', d); if (d !== '2026-12-03') add.run('1000000000002', d); }
  let r = gapReport(db, { days: 7, endDay: '2026-12-07' });
  assert.strictEqual(r.complete, false);
  assert.deepStrictEqual(r.rows.map((x) => [x.name, x.missing]), [['Leite', []], ['Pão', ['2026-12-03']]]);
  add.run('1000000000002', '2026-12-03');
  r = gapReport(db, { days: 7, endDay: '2026-12-07' });
  assert.strictEqual(r.complete, true);
});
