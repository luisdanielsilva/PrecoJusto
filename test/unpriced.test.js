// Products nobody priced are deleted after a day (owner, 2026-12-10); anything that uses a product keeps it.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, migrate } = require('../src/db');
const { deleteUnpricedProducts, unpricedProducts } = require('../src/unpriced');

function setup() {
  const db = openDb(':memory:');
  migrate(db);
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('A', 'a', 'a@example.org')").run();
  db.prepare("INSERT INTO stores (id, name, chain, lat, lon) VALUES ('s1', 'Loja', 'Continente', 41.5, -8.4)").run();
  const add = (ean, at) => db.prepare('INSERT INTO products (ean, name, created_at) VALUES (?, ?, ?)').run(ean, `P${ean}`, at);
  return { db, add };
}
const NOW = new Date('2026-12-11T04:30:00Z');

test('a product with no price for a day goes, with its pending links, Open Prices cache and package photo', () => {
  const { db, add } = setup();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-unpriced-'));
  fs.mkdirSync(path.join(dir, 'products'));
  fs.writeFileSync(path.join(dir, 'products', 'pic.jpg'), 'x');
  add('1111111111116', '2026-12-10T04:00:00Z'); // unpriced, a day old: goes
  db.prepare("UPDATE products SET photo_path = 'pic.jpg' WHERE ean = '1111111111116'").run();
  db.prepare("INSERT INTO chain_links (ean, chain, status) VALUES ('1111111111116', 'Continente', 'pending')").run();
  db.prepare("INSERT INTO open_prices_cache (ean, fetched_at, result_json) VALUES ('1111111111116', 1, '{}')").run();
  add('2222222222222', '2026-12-10T16:37:00Z'); // unpriced but scanned 12 h ago: stays for now
  add('3333333333338', '2026-12-01T10:00:00Z'); // priced: stays
  db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES ('c1', 1, '3333333333338', 's1', 99, '2026-12-01')").run();
  add('4444444444444', '2026-12-01T10:00:00Z'); // tracked online (a matched chain link): stays
  db.prepare("INSERT INTO chain_links (ean, chain, status) VALUES ('4444444444444', 'Pingo Doce', 'matched')").run();

  assert.deepStrictEqual(unpricedProducts(db, { now: NOW }).map((r) => r.ean), ['1111111111116']);
  const r = deleteUnpricedProducts(db, { now: NOW, dir });
  assert.deepStrictEqual(r, { deleted: 1, eans: ['1111111111116'] });
  assert.deepStrictEqual(db.prepare('SELECT ean FROM products ORDER BY ean').pluck().all(), ['2222222222222', '3333333333338', '4444444444444']);
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM chain_links WHERE ean = '1111111111116'").pluck().get(), 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) FROM open_prices_cache WHERE ean = '1111111111116'").pluck().get(), 0);
  assert.ok(!fs.existsSync(path.join(dir, 'products', 'pic.jpg')), 'its package photo is deleted');
  assert.deepStrictEqual(deleteUnpricedProducts(db, { now: new Date('2026-12-12T04:30:00Z'), dir }).eans, ['2222222222222'], 'the next day');
});

test('migration 047: products have announced_at', () => {
  const db = openDb(':memory:');
  migrate(db);
  const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  assert.ok(cols.includes('announced_at'));
});
