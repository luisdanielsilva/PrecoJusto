#!/usr/bin/env node
// usage: node scripts/set-top.js <user id> [off]   — give (or take back) "Contribuidor de topo" by hand: the full price
// statistics, whatever the person's points. The automatic top 10 % needs nothing from you. The owner's decision.
const { openDb, migrate } = require('../src/db');
const db = openDb();
migrate(db);
const r = db.prepare('UPDATE users SET top_grant = ? WHERE id = ?').run(process.argv[3] === 'off' ? 0 : 1, Number(process.argv[2]));
console.log(r.changes ? 'done' : 'no such user');
db.close();
