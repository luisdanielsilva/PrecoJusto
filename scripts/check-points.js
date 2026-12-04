#!/usr/bin/env node
// Every point must trace back to a verified price. Exits 1 and lists the exceptions if not.
const { openDb, migrate } = require('../src/db');
const { orphanPoints } = require('../src/points');
const db = openDb();
migrate(db);
const bad = orphanPoints(db);
console.log(bad.length ? `${bad.length} point entries without a verified price:\n${bad.map((b) => `  #${b.id} user ${b.user_id} purchase ${b.purchase_id} ${b.reason}`).join('\n')}` : 'ok: every point traces back to a verified price');
db.close();
process.exit(bad.length ? 1 : 0);
