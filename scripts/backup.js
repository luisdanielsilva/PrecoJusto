#!/usr/bin/env node
// Nightly backup of the database into BACKUP_DIR (default ~/backups/precojusto), with retention.
const path = require('node:path');
const os = require('node:os');
const { backup, prune } = require('../src/backup');
const { DEFAULT_DB_PATH } = require('../src/db');

const dbPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : DEFAULT_DB_PATH;
const dir = process.env.BACKUP_DIR || path.join(os.homedir(), 'backups', 'precojusto');

backup(dbPath, dir).then((file) => {
  const { kept, removed } = prune(dir);
  console.log(`backup ${file} (${kept.length} kept, ${removed.length} removed)`);
}).catch((err) => {
  if (err.code === 'SQLITE_CANTOPEN' || /does not exist/.test(err.message)) {
    console.log(`no database at ${dbPath} yet, nothing to back up`);
    return;
  }
  console.error(`backup FAILED: ${err.message}`);
  process.exit(1);
});
