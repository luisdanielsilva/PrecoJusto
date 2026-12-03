#!/usr/bin/env node
// usage: node scripts/restore-check.js [backup.db.gz]   (default: the newest backup)
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { restoreCheck } = require('../src/backup');
const { DEFAULT_DB_PATH } = require('../src/db');

const dir = process.env.BACKUP_DIR || path.join(os.homedir(), 'backups', 'precojusto');
const file = process.argv[2] || fs.readdirSync(dir).filter((f) => f.endsWith('.db.gz')).sort().map((f) => path.join(dir, f)).pop();
if (!file) { console.error(`no backups in ${dir}`); process.exit(1); }
const live = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : DEFAULT_DB_PATH;

try {
  const r = restoreCheck(file, live);
  console.log(`${path.basename(file)}: integrity ${r.integrity}`);
  for (const c of r.counts) {
    const note = c.live === null ? '' : c.live === c.backup ? '  (= live)' : `  (live now ${c.live})`;
    console.log(`  ${c.table.padEnd(20)} ${String(c.backup).padStart(7)}${note}`);
  }
  console.log(r.ok ? 'restore-check: ok' : 'restore-check: FAILED');
  process.exit(r.ok ? 0 : 1);
} catch (err) {
  console.error(`restore-check: FAILED: ${err.message}`);
  process.exit(1);
}
