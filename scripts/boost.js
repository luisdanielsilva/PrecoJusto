#!/usr/bin/env node
// usage: node scripts/boost.js start --until YYYY-MM-DD [--city Braga]   (the owner's decision; public end date)
//        node scripts/boost.js status
const { parseArgs } = require('node:util');
const { openDb, migrate } = require('../src/db');
const { boostStatus } = require('../src/boost');
const { values, positionals } = parseArgs({ allowPositionals: true, options: { until: { type: 'string' }, city: { type: 'string', default: 'Braga' } } });
const db = openDb();
migrate(db);
const today = new Date().toISOString().slice(0, 10);
if (positionals[0] === 'start') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.until || '') || values.until <= today) { console.error('give a future end date: --until YYYY-MM-DD'); process.exit(2); }
  db.prepare('INSERT INTO boost (city, starts, ends) VALUES (?, ?, ?)').run(values.city, today, values.until);
}
console.log(JSON.stringify(boostStatus(db, today), null, 1));
db.close();
