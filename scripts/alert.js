#!/usr/bin/env node
// Run by systemd OnFailure= with the failed unit's name: emails the last 30 log lines, once per unit per day.
const { openDb, migrate } = require('../src/db');
const { alertFailure } = require('../src/alert');
const { appendLog } = require('../src/logfile');
const path = require('node:path');

const unit = process.argv[2];
if (!unit) { console.error('usage: node scripts/alert.js <unit>'); process.exit(2); }
const db = openDb();
migrate(db);
alertFailure(db, unit).then((r) => {
  const line = { at: new Date().toISOString(), unit, sent: r.sent, reason: r.reason || null };
  appendLog(path.join(__dirname, '..', 'logs', 'alerts.log'), JSON.stringify(line));
  console.log(JSON.stringify(line));
}).catch((err) => { console.error(`alert FAILED: ${err.message}`); process.exitCode = 1; }).finally(() => db.close());
