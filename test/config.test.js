const { test } = require('node:test');
const assert = require('node:assert');
const { loadConfig } = require('../src/config');

test('defaults: port 3210, bound to localhost', () => {
  const c = loadConfig({});
  assert.strictEqual(c.port, 3210);
  assert.strictEqual(c.host, '127.0.0.1');
});

test('PORT from the environment', () => {
  assert.strictEqual(loadConfig({ PORT: '4000' }).port, 4000);
});

test('an invalid PORT fails with a clear message', () => {
  for (const PORT of ['abc', '0', '70000', '12.5']) {
    assert.throws(() => loadConfig({ PORT }), /PORT must be a whole number between 1 and 65535/);
  }
});

test('a missing required variable is named in the error', () => {
  assert.throws(() => loadConfig({}, ['CONTACT_EMAIL']), /Missing required setting CONTACT_EMAIL/);
});
