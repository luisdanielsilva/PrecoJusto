#!/usr/bin/env node
// Hourly safety run, and what a new scan starts in the background. Exits at once when nothing is pending.
const { openDb, migrate } = require('../src/db');
const { runBatch } = require('../src/matcher/batch');

const db = openDb();
migrate(db);
runBatch(db)
  .then((r) => { console.log(JSON.stringify(r)); })
  .catch((err) => { console.error(`matcher-batch FAILED: ${err.message}`); process.exitCode = 1; })
  .finally(() => db.close());
