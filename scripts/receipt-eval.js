#!/usr/bin/env node
// usage: node scripts/receipt-eval.js <folder>
// The folder holds N.jpg + N.json (expected: {chain, date, total_cents, lines:[{text, price_cents}]}). It must stay
// OUTSIDE the repo (receipts are personal). Each photo is read with the live reader (#85) into a scratch database.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { photoReader, capUsd } = require('../src/ai');
const { openDb, migrate } = require('../src/db');
const { readReceipt } = require('../src/receipts');
const { scoreReceipt } = require('../src/receipt-eval');

(async () => {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) { console.error('usage: node scripts/receipt-eval.js <folder outside the repo>'); process.exit(2); }
  if (path.resolve(dir).startsWith(path.resolve(__dirname, '..'))) { console.error('refusing: keep receipts outside the repository'); process.exit(2); }
  const scratch = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'precos-receval-')), 'eval.db');
  const db = openDb(scratch);
  migrate(db);
  db.prepare("INSERT INTO users (name) VALUES ('eval')").run();
  const client = photoReader(); // the configured provider (src/ai.js: AI_PROVIDER, AI_MODEL, ...)
  if (!client) { console.error('no reader: set XAI_API_KEY (or ANTHROPIC_API_KEY)'); process.exit(2); }
  console.log('| receipt | chain | lines right | corrections | total | date |\n|---|---|---|---|---|---|');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jpg')).sort()) {
    const expected = JSON.parse(fs.readFileSync(path.join(dir, f.replace(/\.jpg$/, '.json')), 'utf8'));
    const r = await readReceipt(db, 1, fs.readFileSync(path.join(dir, f)), { client, capUsd: capUsd() || 5 });
    if (!r.ok) { console.log(`| ${f} | — | failed: ${r.message} | | | |`); continue; }
    const rec = db.prepare('SELECT * FROM receipts WHERE id = ?').get(r.receipt_id);
    const lines = db.prepare('SELECT text, price_cents FROM receipt_lines WHERE receipt_id = ?').all(r.receipt_id);
    const s = scoreReceipt(expected, { chain: rec.chain, date: rec.day, total_cents: rec.total_cents, lines });
    console.log(`| ${f} | ${rec.chain} | ${s.right}/${s.lines_expected} | ${s.corrections} | ${s.total_ok ? '✓' : '✗'} | ${s.date_ok ? '✓' : '✗'} |`);
  }
  db.close();
  fs.rmSync(path.dirname(scratch), { recursive: true, force: true });
})();
