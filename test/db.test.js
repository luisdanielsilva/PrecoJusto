const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, migrate } = require('../src/db');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'precos-test-'));

function freshDb(t) {
  const dir = tmpDir();
  const db = openDb(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name);

test('a fresh database gets every migration and the four tables', (t) => {
  const db = freshDb(t);
  const applied = migrate(db);
  assert.ok(applied.includes(1));
  for (const name of ['users', 'stores', 'products', 'purchases', 'schema_migrations']) {
    assert.ok(tables(db).includes(name), `missing table ${name}`);
  }
  assert.strictEqual(db.pragma('journal_mode', { simple: true }), 'wal');
  assert.strictEqual(db.pragma('foreign_keys', { simple: true }), 1);
});

test('running the migrations again changes nothing', (t) => {
  const db = freshDb(t);
  migrate(db);
  const before = db.prepare('SELECT * FROM schema_migrations').all();
  assert.deepStrictEqual(migrate(db), []);
  assert.deepStrictEqual(db.prepare('SELECT * FROM schema_migrations').all(), before);
});

test('a failing migration rolls back and leaves the previous version', (t) => {
  const db = freshDb(t);
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '001_ok.sql'), 'CREATE TABLE a (x INTEGER);');
  fs.writeFileSync(path.join(dir, '002_broken.sql'), 'CREATE TABLE b (x INTEGER); THIS IS NOT SQL;');
  assert.throws(() => migrate(db, dir), /002_broken\.sql/);
  assert.deepStrictEqual(db.prepare('SELECT version FROM schema_migrations').all(), [{ version: 1 }]);
  assert.ok(tables(db).includes('a'));
  assert.ok(!tables(db).includes('b'), 'table b from the failed migration must not exist');
});

test('migration files with duplicate or badly named versions are refused', (t) => {
  const db = freshDb(t);
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '001_a.sql'), 'SELECT 1;');
  fs.writeFileSync(path.join(dir, '001_b.sql'), 'SELECT 1;');
  assert.throws(() => migrate(db, dir), /Duplicate migration version 1/);
  fs.rmSync(path.join(dir, '001_b.sql'));
  fs.writeFileSync(path.join(dir, 'oops.sql'), 'SELECT 1;');
  assert.throws(() => migrate(db, dir), /Bad migration file name oops\.sql/);
});

function seeded(t) {
  const db = freshDb(t);
  migrate(db);
  db.prepare("INSERT INTO users (name) VALUES ('Test')").run();
  db.prepare("INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('node/1', 'Continente', 'Continente Teste', 'Braga', 41.55, -8.42)").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5601234567890')").run();
  return db;
}

const insertPurchase = (db, over = {}) => db.prepare(
  `INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day)
   VALUES (@client_id, @user_id, @ean, @store_id, @price_cents, @day)`,
).run({ client_id: 'c-1', user_id: 1, ean: '5601234567890', store_id: 'node/1', price_cents: 105, day: '2026-12-03', ...over });

test('a valid purchase is accepted', (t) => {
  const db = seeded(t);
  insertPurchase(db);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM purchases').get().n, 1);
});

test('a purchase with an unknown user, a price of 0 or a repeated client_id fails', (t) => {
  const db = seeded(t);
  assert.throws(() => insertPurchase(db, { user_id: 99 }), /FOREIGN KEY/);
  assert.throws(() => insertPurchase(db, { price_cents: 0 }), /CHECK/);
  assert.throws(() => insertPurchase(db, { price_cents: 1.5 }), /CHECK/);
  assert.throws(() => insertPurchase(db, { day: '03/12/2026' }), /CHECK/);
  insertPurchase(db);
  assert.throws(() => insertPurchase(db), /UNIQUE/);
});

test('products only take 8- or 13-digit barcodes', (t) => {
  const db = seeded(t);
  assert.throws(() => db.prepare("INSERT INTO products (ean) VALUES ('12345')").run(), /CHECK/);
  assert.throws(() => db.prepare("INSERT INTO products (ean) VALUES ('560123456789X')").run(), /CHECK/);
  db.prepare("INSERT INTO products (ean) VALUES ('96385074')").run();
});
