const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('deploy scripts have valid bash syntax and are executable', () => {
  for (const f of ['scripts/deploy.sh', 'scripts/install-units.sh']) {
    execFileSync('bash', ['-n', path.join(root, f)]);
    assert.ok(fs.statSync(path.join(root, f)).mode & 0o100, `${f} is not executable`);
  }
});

test('the service unit runs the app from the running copy with restart on failure', () => {
  const unit = fs.readFileSync(path.join(root, 'deploy/systemd/precojusto.service'), 'utf8');
  assert.match(unit, /WorkingDirectory=%h\/apps\/precojusto/);
  assert.match(unit, /ExecStart=\/usr\/bin\/node --env-file-if-exists=\.env src\/server\.js/);
  assert.match(unit, /Restart=on-failure/);
  assert.match(unit, /WantedBy=default\.target/);
});
