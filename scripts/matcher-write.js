#!/usr/bin/env node
// Reads one matcher output (JSON) from stdin, validates it and writes it. Exit 0 = something applied, 1 = nothing.
// Claude's raw `--output-format json` envelope is accepted too: the JSON inside its `result` text is used.
const fs = require('node:fs');
const path = require('node:path');
const { openDb, migrate } = require('../src/db');
const { applyMatcherOutput } = require('../src/matcher/write');
const { appendLog } = require('../src/logfile');

function parseInput(text) {
  let data = JSON.parse(text);
  if (data && typeof data.result === 'string') {
    const m = /\{[\s\S]*\}/.exec(data.result); // the JSON object inside Claude's answer
    data = m ? JSON.parse(m[0]) : null;
  }
  return data;
}

const logLine = (obj) => {
  const dir = path.join(__dirname, '..', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  appendLog(path.join(dir, 'matcher.log'), JSON.stringify({ at: new Date().toISOString(), ...obj }));
};

let input;
try {
  input = parseInput(fs.readFileSync(0, 'utf8'));
} catch (err) {
  logLine({ error: `not JSON: ${err.message}` });
  console.error(`matcher-write: not JSON (${err.message})`);
  process.exit(1);
}
const db = openDb();
try {
  migrate(db);
  const result = applyMatcherOutput(db, input);
  logLine({ ean: input && input.ean, ...result });
  console.log(JSON.stringify(result));
  process.exit(result.applied.length ? 0 : 1);
} finally {
  db.close();
}
