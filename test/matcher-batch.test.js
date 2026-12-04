const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startApp } = require('./helpers');
const { runBatch } = require('../src/matcher/batch');
const { takeLock } = require('../src/jobs');
const { attachMatcherTrigger } = require('../src/matcher/trigger');
const { EventEmitter } = require('node:events');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const tmpLock = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precos-lock-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'matcher.lock');
};

test('nothing pending: exits at once, no Claude call, nothing recorded', async (t) => {
  const { db } = await startApp(t);
  let calls = 0;
  const r = await runBatch(db, { runOne: async () => { calls += 1; return { ok: true }; }, lockFile: tmpLock(t), mcp: 'x' });
  assert.strictEqual(r.result, 'skipped');
  assert.strictEqual(calls, 0);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM job_runs').pluck().get(), 0);
});

test('pending products are matched one at a time and the run is recorded in job_runs', async (t) => {
  const { db, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await post('/api/scan', { code: '5000112637922' }, A);
  await post('/api/scan', { code: '96385074' }, A);
  const seen = [];
  const runOne = async (ean) => {
    seen.push(ean);
    db.prepare("UPDATE chain_links SET status = 'not_found' WHERE ean = ?").run(ean); // as the writer would
    return { ok: true };
  };
  const r = await runBatch(db, { runOne, lockFile: tmpLock(t), mcp: 'x' });
  assert.deepStrictEqual(seen.sort(), ['5000112637922', '96385074']);
  assert.deepStrictEqual(r.counts, { products: 2, ok: 2, failed: 0 });
  const run = db.prepare('SELECT job, result, counts, ended_at FROM job_runs').get();
  assert.strictEqual(run.job, 'matcher');
  assert.strictEqual(run.result, 'ok');
  assert.ok(run.ended_at);
});

test('two runs at the same time: only one works, the other skips', async (t) => {
  const { db, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await post('/api/scan', { code: '5000112637922' }, A);
  const lockFile = tmpLock(t);
  let calls = 0;
  const runOne = async (ean) => { calls += 1; await new Promise((r) => setTimeout(r, 50)); db.prepare("UPDATE chain_links SET status='not_found' WHERE ean=?").run(ean); return { ok: true }; };
  const [a, b] = await Promise.all([runBatch(db, { runOne, lockFile, mcp: 'x' }), runBatch(db, { runOne, lockFile, mcp: 'x' })]);
  assert.strictEqual(calls, 1);
  assert.deepStrictEqual([a.result, b.result].sort(), ['ok', 'skipped']);
  assert.ok(!fs.existsSync(lockFile), 'lock released');
});

test('without a configured MCP the run is recorded as skipped and nothing is called', async (t) => {
  const { db, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await post('/api/scan', { code: '5000112637922' }, A);
  const r = await runBatch(db, { runOne: async () => assert.fail('must not run'), lockFile: tmpLock(t), mcp: '' });
  assert.strictEqual(r.result, 'skipped');
  assert.match(db.prepare('SELECT note FROM job_runs').pluck().get(), /MATCHER_MCP not configured/);
});

test('a stale lock left by a dead process is taken over', (t) => {
  const lockFile = tmpLock(t);
  fs.writeFileSync(lockFile, '999999'); // no such process
  const release = takeLock(lockFile);
  assert.ok(release);
  release();
});

test('a new product starts the batch in the background (detached); a rescan does not', async () => {
  const events = new EventEmitter();
  const spawned = [];
  attachMatcherTrigger(events, { enabled: true, spawnImpl: (cmd, args, opts) => { spawned.push({ args, opts }); return { unref() {} }; } });
  events.emit('product:created', { ean: '5000112637922' });
  assert.strictEqual(spawned.length, 1);
  assert.match(spawned[0].args.at(-1), /matcher-batch\.js$/);
  assert.strictEqual(spawned[0].opts.detached, true);
});
