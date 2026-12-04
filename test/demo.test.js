const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { startApp } = require('./helpers');
const { seedDemo, DEMO_EAN } = require('../src/demo');

const TODAY = '2026-12-04';

test('8 months of demo data: stats and trend match the values worked out by hand', async (t) => {
  const { paidStats, trend } = await import('../public/js/stats.mjs');
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui' }] });
  seedDemo(db, TODAY);
  const body = await (await get(`/api/product/${DEMO_EAN}`, { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  const s = paidStats(body.purchases, TODAY);
  // paid: 89 (200 days ago), 95 (100), 79 (43, promotion), 99 (10)
  assert.strictEqual(s.last.price_cents, 99);
  assert.strictEqual(s.lowest.price_cents, 79);
  assert.strictEqual(s.average_12m, 91); // (89 + 95 + 79 + 99) / 4 = 90.5 → 91
  // Continente: window 150–210 days ago = one day at 95 (n = 150) and sixty at 89 → median 89; now 99 → +11.2 %
  const allOnline = db.prepare('SELECT chain, day, price_cents, promo FROM online_prices').all();
  assert.deepStrictEqual(trend(allOnline, 'Continente', TODAY), { status: 'ok', current_cents: 99, before_cents: 89, pct: 11.2, direction: 'up' });
  // Pingo Doce: 92 throughout the window; now 105 → +14.1 %
  assert.deepStrictEqual(trend(allOnline, 'Pingo Doce', TODAY), { status: 'ok', current_cents: 105, before_cents: 92, pct: 14.1, direction: 'up' });
  // the API's 400-day history includes the promotion week (7 days at 79)
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM online_prices WHERE chain = 'Pingo Doce' AND promo = 1").pluck().get(), 7);
});

test('the seed script refuses the real database', () => {
  const script = path.join(__dirname, '..', 'scripts', 'seed-demo.js');
  for (const dbPath of ['data/precos.db', '/tmp/precos-real.db']) {
    try {
      execFileSync('node', [script], { env: { ...process.env, DB_PATH: dbPath }, stdio: 'pipe' });
      assert.fail(`should refuse ${dbPath}`);
    } catch (err) {
      assert.strictEqual(err.status, 2);
      assert.match(err.stderr.toString(), /refusing/);
    }
  }
});
