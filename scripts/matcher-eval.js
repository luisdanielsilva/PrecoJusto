#!/usr/bin/env node
// usage: node scripts/matcher-eval.js [test/matcher-set.json] [--run]
// --run first matches every product in the set (needs the price MCP), then scores what is in the database.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { openDb, migrate } = require('../src/db');
const { addPendingLinks } = require('../src/chain-links');
const { scoreMatcher } = require('../src/matcher/eval');

const file = process.argv.find((a) => a.endsWith('.json')) || path.join(__dirname, '..', 'test', 'matcher-set.json');
if (!fs.existsSync(file)) { console.error(`no test set at ${file} (copy test/matcher-set.example.json)`); process.exit(2); }
const set = JSON.parse(fs.readFileSync(file, 'utf8'));
const db = openDb();
migrate(db);
if (process.argv.includes('--run')) {
  for (const p of set.products) {
    db.prepare('INSERT OR IGNORE INTO products (ean, name, brand, quantity, name_source) VALUES (?, ?, ?, ?, ?)').run(p.ean, p.name, p.brand, p.quantity, 'user');
    db.prepare("UPDATE chain_links SET status = 'pending' WHERE ean = ?").run(p.ean);
    addPendingLinks(db, p.ean, Object.keys(p.expect));
    try { execFileSync(path.join(__dirname, 'matcher-run.sh'), [p.ean], { stdio: 'inherit' }); } catch { /* scored as missed */ }
  }
}
const links = {};
for (const p of set.products) links[p.ean] = db.prepare('SELECT chain, status, pid, name, size, note FROM chain_links WHERE ean = ?').all(p.ean);
const { rows, totals, done } = scoreMatcher(set, links);
console.log('| product | chain | expected | got | verdict |\n|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.name} | ${r.chain} | ${r.expected ?? 'not_found'} | ${r.got ?? '—'} | ${r.verdict} |`);
console.log(`\n${JSON.stringify(totals)}\n${done ? 'DONE: no multipack mistakes, no wrong Continente match, every match has a reason' : 'NOT DONE'}`);
db.close();
process.exit(done ? 0 : 1);
