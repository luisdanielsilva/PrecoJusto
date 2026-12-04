#!/usr/bin/env node
// usage: node scripts/set-pro.js <user id> [off]   — invite (or remove) a professional scanner. The owner's decision.
const { openDb, migrate } = require('../src/db');
const db = openDb();
migrate(db);
const r = db.prepare('UPDATE users SET is_pro = ? WHERE id = ?').run(process.argv[3] === 'off' ? 0 : 1, Number(process.argv[2]));
console.log(r.changes ? 'done' : 'no such user');
db.close();
