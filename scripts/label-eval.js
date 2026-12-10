#!/usr/bin/env node
// usage: node scripts/label-eval.js <folder>
// The folder holds label photos named <cents>.jpg or <cents>-anything.jpg (the true price in cents). Keep it OUTSIDE the
// repo. Each photo is read with the live reader (#121) into a scratch database; prints a results table for the PR.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { photoReader, capUsd } = require('../src/ai');
const { openDb, migrate } = require('../src/db');
const { readLabel } = require('../src/label-read');

(async () => {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) { console.error('usage: node scripts/label-eval.js <folder outside the repo>'); process.exit(2); }
  if (path.resolve(dir).startsWith(path.resolve(__dirname, '..'))) { console.error('refusing: keep photos outside the repository'); process.exit(2); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-labeleval-'));
  const db = openDb(path.join(tmp, 'eval.db'));
  migrate(db);
  db.prepare("INSERT INTO users (name) VALUES ('eval')").run();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('e', 'Eval', 'Eval', 0, 0)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('0000000000000', 'eval')").run();
  const client = photoReader(); // the configured provider (src/ai.js: AI_PROVIDER, AI_MODEL, ...)
  if (!client) { console.error('no reader: set XAI_API_KEY (or ANTHROPIC_API_KEY)'); process.exit(2); }
  let right = 0, n = 0;
  console.log('| photo | true | read | result |\n|---|---|---|---|');
  for (const f of fs.readdirSync(dir).filter((x) => /^\d+(-.*)?\.jpe?g$/i.test(x)).sort()) {
    const truth = Number(f.match(/^\d+/)[0]);
    fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
    const id = db.prepare(`INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, proof, photo_path)
      VALUES (?, 1, '0000000000000', 'e', ?, '2026-01-01', 'label_photo', ?)`).run(`eval-${f}-xxxxxxxx`, truth, f).lastInsertRowid;
    const r = await readLabel(db, id, { client, dir: tmp, capUsd: capUsd() || 5 });
    n++; if (r.check === 'match') right++;
    console.log(`| ${f} | ${truth} | ${r.read_cents ?? '—'} | ${r.ok ? r.check : r.reason} |`);
  }
  console.log(`\n${right}/${n} read correctly`);
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
})();
