const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { appendLog } = require('../src/logfile');

test('writing past the limit rotates old files and keeps the total capped', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'x.log');
  const line = 'y'.repeat(99); // 100 bytes with the newline
  for (let i = 0; i < 500; i++) appendLog(file, `${String(i).padStart(4, '0')}${line.slice(4)}`, { maxBytes: 1000, keep: 4 });
  const files = fs.readdirSync(dir).sort();
  assert.deepStrictEqual(files, ['x.log', 'x.log.1', 'x.log.2', 'x.log.3']);
  const total = files.reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0);
  assert.ok(total <= 4000, `total ${total} bytes`);
  assert.ok(fs.readFileSync(file, 'utf8').trimEnd().endsWith(line.slice(4)), 'newest lines are in x.log');
  assert.match(fs.readFileSync(file, 'utf8'), /^0490/m, 'the current file has the latest entries');
  assert.ok(fs.statSync(file).size <= 1000);
});
