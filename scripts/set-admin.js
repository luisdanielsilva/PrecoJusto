#!/usr/bin/env node
// usage: node scripts/set-admin.js <user id>   — the owner becomes the moderator (only on the server, never via the app).
const { openDb, migrate } = require('../src/db');
const db = openDb();
migrate(db);
const r = db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(Number(process.argv[2]));
console.log(r.changes ? `user ${process.argv[2]} is now admin` : 'no such user');
db.close();
