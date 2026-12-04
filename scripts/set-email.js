#!/usr/bin/env node
// usage: node scripts/set-email.js --user <id> --email <address>   (run on the server; addresses are never committed)
const { parseArgs } = require('node:util');
const { openDb, migrate } = require('../src/db');

const { values } = parseArgs({ options: { user: { type: 'string' }, email: { type: 'string' } } });
if (!values.user || !values.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) {
  console.error('usage: node scripts/set-email.js --user <id> --email <address>');
  process.exit(2);
}
const db = openDb();
migrate(db);
const r = db.prepare('UPDATE users SET email = ? WHERE id = ?').run(values.email.trim().toLowerCase(), Number(values.user));
console.log(r.changes ? `user ${values.user}: email set` : `no user ${values.user}`);
db.close();
process.exit(r.changes ? 0 : 1);
