// SQLite access and numbered migrations (migrations/NNN_name.sql, applied in order, each in a transaction).
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'precos.db');

function openDb(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

function readMigrations(dir) {
  const seen = new Map();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const m = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(file);
    if (!m) throw new Error(`Bad migration file name ${file} (expected NNN_name.sql)`);
    const version = Number(m[1]);
    if (seen.has(version)) throw new Error(`Duplicate migration version ${version}: ${seen.get(version)} and ${file}`);
    seen.set(version, file);
  }
  return [...seen].map(([version, file]) => ({ version, file, sql: fs.readFileSync(path.join(dir, file), 'utf8') }));
}

// Applies every migration not applied yet. Returns the versions applied now.
function migrate(db, dir = MIGRATIONS_DIR) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  )`);
  const done = new Set(db.prepare('SELECT version FROM schema_migrations').pluck().all());
  const applied = [];
  for (const { version, file, sql } of readMigrations(dir)) {
    if (done.has(version)) continue;
    try {
      db.transaction(() => {
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(version, file);
      })();
    } catch (err) {
      throw new Error(`Migration ${file} failed and was rolled back: ${err.message}`);
    }
    applied.push(version);
  }
  return applied;
}

module.exports = { openDb, migrate, DEFAULT_DB_PATH };
