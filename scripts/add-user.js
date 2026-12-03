#!/usr/bin/env node
// Adds a user. Run on the server only: user names are never committed.
// usage: node scripts/add-user.js --name <name> [--tailscale-login <login>]
const { parseArgs } = require('node:util');
const { openDb, migrate } = require('../src/db');

let values;
try {
  ({ values } = parseArgs({ options: { name: { type: 'string' }, 'tailscale-login': { type: 'string' } } }));
  if (!values.name) throw new Error('--name is required');
} catch (err) {
  console.error(`${err.message}\nusage: node scripts/add-user.js --name <name> [--tailscale-login <login>]`);
  process.exit(2);
}

const db = openDb();
try {
  migrate(db);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (name, tailscale_login) VALUES (?, ?)')
    .run(values.name.trim(), values['tailscale-login'] || null);
  console.log(`Added user ${lastInsertRowid}: ${values.name.trim()}`);
} catch (err) {
  console.error(/UNIQUE/.test(err.message) ? 'That Tailscale login already belongs to a user.' : err.message);
  process.exitCode = 1;
} finally {
  db.close();
}
