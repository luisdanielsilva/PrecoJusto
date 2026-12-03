const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, migrate } = require('../src/db');
const { backup, prune, restoreCheck } = require('../src/backup');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-bk-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'live.db');
  const db = openDb(dbPath);
  migrate(db);
  db.prepare("INSERT INTO users (name) VALUES ('A'), ('B')").run();
  return { dir, dbPath, db };
}

test('backup while the database is open, then restore-check reports ok and equal counts', async (t) => {
  const { dir, dbPath, db } = setup(t);
  const file = await backup(dbPath, path.join(dir, 'bk'), '2026-12-03');
  assert.ok(file.endsWith('precos-2026-12-03.db.gz'));
  const r = restoreCheck(file, dbPath);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.integrity, 'ok');
  const users = r.counts.find((c) => c.table === 'users');
  assert.deepStrictEqual(users, { table: 'users', backup: 2, live: 2 });
  db.close();
});

test('a corrupted backup fails loudly', async (t) => {
  const { dir, dbPath, db } = setup(t);
  const file = await backup(dbPath, path.join(dir, 'bk'), '2026-12-03');
  const bytes = fs.readFileSync(file);
  bytes[Math.floor(bytes.length / 2)] ^= 0xff;
  fs.writeFileSync(file, bytes);
  assert.throws(() => restoreCheck(file, dbPath));
  db.close();
});

test('retention keeps exactly 14 daily + newest of 6 earlier months', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-prune-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // every day from 2026-01-01 to 2026-12-03
  for (let d = new Date('2026-01-01'); d <= new Date('2026-12-03'); d.setUTCDate(d.getUTCDate() + 1)) {
    fs.writeFileSync(path.join(dir, `precos-${d.toISOString().slice(0, 10)}.db.gz`), 'x');
  }
  const { kept } = prune(dir);
  const daily = kept.filter((f) => f >= 'precos-2026-11-20');
  assert.strictEqual(daily.length, 14);
  const older = kept.filter((f) => f < 'precos-2026-11-20');
  assert.deepStrictEqual(older, ['precos-2026-06-30.db.gz', 'precos-2026-07-31.db.gz', 'precos-2026-08-31.db.gz',
    'precos-2026-09-30.db.gz', 'precos-2026-10-31.db.gz', 'precos-2026-11-19.db.gz']);
  assert.strictEqual(kept.length, 20);
  assert.strictEqual(fs.readdirSync(dir).length, 20);
  // running again keeps the same files
  assert.deepStrictEqual(prune(dir).removed, []);
});
