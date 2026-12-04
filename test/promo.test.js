const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');
const { recordOnlinePrice } = require('../src/tracker/store');
const { extractPrice } = require('../src/tracker/extract');

const page = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', 'pages', f), 'utf8');

async function setup(t) {
  const ctx = await startApp(t);
  ctx.db.prepare("INSERT INTO products (ean) VALUES ('5601234567892')").run();
  ctx.row = () => ctx.db.prepare('SELECT price_cents, old_price_cents, promo, promo_until, source FROM online_prices').all();
  return ctx;
}

test('the real promotion page is stored as a promotion with its end date', async (t) => {
  const { db, row } = await setup(t);
  const p = extractPrice(page('pingodoce-promo.html'), 'Pingo Doce', { today: new Date('2026-12-04T10:00:00Z') });
  recordOnlinePrice(db, { ean: '5601234567892', chain: 'Pingo Doce', day: '2026-12-04', ...p });
  assert.deepStrictEqual(row(), [{ price_cents: 229, old_price_cents: 299, promo: 1, promo_until: '2026-12-07', source: 'gtm-info' }]);
});

test('the normal page is not a promotion', async (t) => {
  const { db, row } = await setup(t);
  recordOnlinePrice(db, { ean: '5601234567892', chain: 'Pingo Doce', day: '2026-12-04', ...extractPrice(page('pingodoce-product.html'), 'Pingo Doce') });
  assert.deepStrictEqual(row(), [{ price_cents: 55, old_price_cents: null, promo: 0, promo_until: null, source: 'gtm-info' }]);
});

test('an "old price" equal to or below today\'s is not a promotion', async (t) => {
  const { db, row } = await setup(t);
  recordOnlinePrice(db, { ean: '5601234567892', chain: 'Pingo Doce', day: '2026-12-04', price_cents: 100, old_price_cents: 100, promo_until: '2026-12-07', source: 'x' });
  assert.deepStrictEqual(row()[0], { price_cents: 100, old_price_cents: null, promo: 0, promo_until: null, source: 'x' });
});

test('a rerun the same day overwrites; another day adds a row', async (t) => {
  const { db, row } = await setup(t);
  const base = { ean: '5601234567892', chain: 'Pingo Doce', source: 'tracker' };
  recordOnlinePrice(db, { ...base, day: '2026-12-04', price_cents: 100 });
  recordOnlinePrice(db, { ...base, day: '2026-12-04', price_cents: 90, old_price_cents: 100 });
  assert.strictEqual(row().length, 1);
  assert.strictEqual(row()[0].promo, 1);
  recordOnlinePrice(db, { ...base, day: '2026-12-05', price_cents: 100 });
  assert.strictEqual(row().length, 2);
});
