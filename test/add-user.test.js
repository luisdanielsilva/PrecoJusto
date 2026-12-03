const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Database = require('better-sqlite3');

const script = path.join(__dirname, '..', 'scripts', 'add-user.js');

test('add-user creates a user, refuses a duplicate Tailscale login', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, DB_PATH: path.join(dir, 'u.db') };
  const out = execFileSync('node', [script, '--name', 'Ana', '--tailscale-login', 'ana@example.com'], { env }).toString();
  assert.match(out, /Added user 1: Ana/);
  assert.throws(() => execFileSync('node', [script, '--name', 'Outra', '--tailscale-login', 'ana@example.com'], { env, stdio: 'pipe' }));
  assert.throws(() => execFileSync('node', [script], { env, stdio: 'pipe' }));
  const db = new Database(env.DB_PATH, { readonly: true });
  assert.deepStrictEqual(db.prepare('SELECT id, name, tailscale_login FROM users').all(), [{ id: 1, name: 'Ana', tailscale_login: 'ana@example.com' }]);
  db.close();
});
