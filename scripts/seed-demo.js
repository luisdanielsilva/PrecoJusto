#!/usr/bin/env node
// usage: DB_PATH=data/demo.db node scripts/seed-demo.js   — refuses the real database.
const path = require('node:path');
const { openDb, migrate, DEFAULT_DB_PATH } = require('../src/db');
const { seedDemo } = require('../src/demo');
const { todayLisbon } = require('../public/js/format.mjs');

const target = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : DEFAULT_DB_PATH;
if (target === DEFAULT_DB_PATH || target === path.resolve('data/precos.db') || !/demo/.test(path.basename(target))) {
  console.error(`refusing to seed ${target}: use a demo database, e.g. DB_PATH=data/demo.db`);
  process.exit(2);
}
const db = openDb(target);
migrate(db);
const ean = seedDemo(db, todayLisbon());
console.log(`demo data written to ${target}; open the product ${ean}`);
db.close();
