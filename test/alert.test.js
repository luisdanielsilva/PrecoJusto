const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');
const { alertFailure } = require('../src/alert');

test('one email per unit per day, with the last log lines; a different unit still alerts', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare("UPDATE users SET email = 'ana@example.com'").run();
  const outbox = [];
  const send = async (m) => { outbox.push(m); return { sent: true }; };
  const tail = () => 'line 1\nERROR: boom';
  await alertFailure(db, 'precojusto-tracker.service', { today: '2026-12-04', send, tail });
  await alertFailure(db, 'precojusto-tracker.service', { today: '2026-12-04', send, tail });
  assert.strictEqual(outbox.length, 1);
  assert.match(outbox[0].subject, /precojusto-tracker\.service falhou/);
  assert.match(outbox[0].text, /ERROR: boom/);
  await alertFailure(db, 'precojusto-backup.service', { today: '2026-12-04', send, tail });
  await alertFailure(db, 'precojusto-tracker.service', { today: '2026-12-05', send, tail });
  assert.strictEqual(outbox.length, 3);
});

test('a failed send is not recorded, so the next failure tries again', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  const r = await alertFailure(db, 'x.service', { today: '2026-12-04', send: async () => ({ sent: false, reason: 'not configured' }), tail: () => '', to: 'ops@example.com' });
  assert.strictEqual(r.sent, false);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM ops_alerts').pluck().get(), 0);
});

test('every job unit in the repo has OnFailure pointing at the alert', () => {
  const dir = path.join(__dirname, '..', 'deploy', 'systemd');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.service') && !x.includes('@'))) {
    assert.match(fs.readFileSync(path.join(dir, f), 'utf8'), /^OnFailure=precojusto-alert@%n\.service$/m, f);
  }
});
