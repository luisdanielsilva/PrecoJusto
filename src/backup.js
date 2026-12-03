// Nightly SQLite backups: online backup API (safe while the app runs), gzip, retention.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const os = require('node:os');
const Database = require('better-sqlite3');

const NAME = /^precos-(\d{4}-\d{2}-\d{2})\.db\.gz$/;

async function backup(dbPath, dir, day = new Date().toISOString().slice(0, 10)) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.precos-${day}.db.tmp`);
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    await db.backup(tmp);
  } finally {
    db.close();
  }
  const out = path.join(dir, `precos-${day}.db.gz`);
  fs.writeFileSync(out + '.part', zlib.gzipSync(fs.readFileSync(tmp)));
  fs.renameSync(out + '.part', out);
  fs.rmSync(tmp, { force: true });
  return out;
}

// Keeps the newest `daily` backups, plus one backup (the newest) of each of the `monthly`
// most recent months among the older files.
function prune(dir, { daily = 14, monthly = 6 } = {}) {
  const files = fs.readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse(); // newest first
  const keep = new Set(files.slice(0, daily));
  const months = new Set();
  for (const f of files.slice(daily)) {
    const month = NAME.exec(f)[1].slice(0, 7);
    if (months.has(month)) continue;
    if (months.size >= monthly) break;
    months.add(month);
    keep.add(f);
  }
  const removed = files.filter((f) => !keep.has(f));
  for (const f of removed) fs.rmSync(path.join(dir, f));
  return { kept: [...keep].sort(), removed };
}

// Restores a backup into a temporary file, checks it, and compares row counts with the live database.
function restoreCheck(backupFile, liveDbPath) {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'precos-restore-')), 'restored.db');
  try {
    fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(backupFile)));
    const restored = new Database(tmp, { readonly: true });
    const integrity = restored.pragma('integrity_check', { simple: true });
    const tables = restored.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all();
    const live = liveDbPath && fs.existsSync(liveDbPath) ? new Database(liveDbPath, { readonly: true }) : null;
    const counts = tables.map((t) => ({
      table: t,
      backup: restored.prepare(`SELECT COUNT(*) FROM "${t}"`).pluck().get(),
      live: live ? live.prepare(`SELECT COUNT(*) FROM "${t}"`).pluck().get() : null,
    }));
    restored.close();
    if (live) live.close();
    return { ok: integrity === 'ok' && tables.length > 0, integrity, counts };
  } finally {
    fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  }
}

module.exports = { backup, prune, restoreCheck };
