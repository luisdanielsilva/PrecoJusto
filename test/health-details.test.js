const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startApp } = require('./helpers');
const { healthDetails } = require('../src/health');

test('a matcher item older than a day, a failed job and an old backup are shown as problems', async (t) => {
  const { db, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-hb-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Leite')").run();
  db.prepare("INSERT INTO chain_links (ean, chain, status, updated_at) VALUES ('1000000000001', 'Pingo Doce', 'pending', '2026-12-01T00:00:00Z')").run();
  db.prepare("INSERT INTO chain_links (ean, chain, status, pid, url, fail_count, last_error) VALUES ('1000000000001', 'Continente', 'matched', '1', 'u', 1, 'HTTP 500')").run();
  db.prepare("INSERT INTO job_runs (job, started_at, ended_at, result, counts) VALUES ('tracker', '2026-12-04T07:20:00Z', '2026-12-04T07:40:00Z', 'failed', '{\"ok\":0}')").run();
  const old = path.join(dir, 'precos-2026-12-01.db.gz');
  fs.writeFileSync(old, 'x');
  fs.utimesSync(old, new Date('2026-12-01T03:30:00Z'), new Date('2026-12-01T03:30:00Z'));
  const h = healthDetails(db, { now: new Date('2026-12-04T12:00:00Z'), backupDir: dir });
  assert.strictEqual(h.stuck.length, 1);
  assert.strictEqual(h.failing[0].last_error, 'HTTP 500');
  assert.strictEqual(h.jobs.find((j) => j.job === 'tracker').result, 'failed');
  assert.strictEqual(h.backup.file, 'precos-2026-12-01.db.gz');
  assert.deepStrictEqual(h.problems, ['1 produto(s) à espera do matcher há mais de 1 dia', 'sem cópia de segurança nas últimas 36 horas', 'a última execução de tracker falhou']);
  assert.strictEqual((await get('/api/health/details')).status, 401, 'only for known users');
  assert.strictEqual((await get('/api/health/details', { headers: { 'Tailscale-User-Login': 'a@x' } })).status, 200);
});
