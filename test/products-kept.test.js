// Scanned products are kept, priced or not, for statistics over time (owner, 2026-12-10): the daily cleanup job
// deletes due label photos only.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('the daily cleanup job never deletes products', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'delete-photos.js'), 'utf8');
  assert.doesNotMatch(src, /unpriced|DELETE FROM products/i);
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'src'))) {
    if (!f.endsWith('.js')) continue;
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'), /DELETE FROM products\b/, f);
  }
});
