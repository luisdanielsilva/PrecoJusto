// The matcher's batch: works through the pending list one product at a time, never two runs at once.
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pendingWork } = require('../chain-links');
const { recordJob, takeLock } = require('../jobs');

const ROOT = path.join(__dirname, '..', '..');
const LOCK = path.join(ROOT, 'logs', 'matcher.lock');

// Runs scripts/matcher-run.sh for one EAN → { ok, code }
function runMatcherFor(ean) {
  return new Promise((resolve) => {
    execFile(path.join(ROOT, 'scripts', 'matcher-run.sh'), [ean], { cwd: ROOT, timeout: 10 * 60 * 1000 }, (err) => {
      resolve({ ok: !err, code: err ? err.code : 0 });
    });
  });
}

// MATCHER_MODE=api (Part 2): the Claude API with a monthly cap, instead of headless Claude Code on the owner's subscription.
function apiRunner(db) {
  const Anthropic = require('@anthropic-ai/sdk');
  const { matchViaApi } = require('./api');
  const client = new Anthropic();
  return async (ean) => {
    const r = await matchViaApi(db, ean, { client, mcpUrl: process.env.MATCHER_MCP_URL, mcpName: process.env.MATCHER_MCP || 'prices', capUsd: process.env.MATCHER_MONTHLY_CAP_USD });
    return { ok: r.ok, reason: r.reason };
  };
}

async function runBatch(db, { runOne, lockFile = LOCK, mcp = process.env.MATCHER_MCP || process.env.MATCHER_MCP_URL, maxProducts = 50 } = {}) {
  if (!runOne) runOne = process.env.MATCHER_MODE === 'api' ? apiRunner(db) : runMatcherFor;
  // Nothing to do: exit at once, without starting Claude.
  if (pendingWork(db).length === 0) return { result: 'skipped', note: 'nothing pending' };
  if (!mcp) {
    return recordJob(db, 'matcher', async () => ({ result: 'skipped', note: 'MATCHER_MCP not configured (#23)' }));
  }
  const release = takeLock(lockFile);
  if (!release) return { result: 'skipped', note: 'another matcher run is going' };
  try {
    return await recordJob(db, 'matcher', async () => {
      const counts = { products: 0, ok: 0, failed: 0 };
      const tried = new Set();
      // Re-read the list after each product: products scanned during the run are picked up too.
      for (;;) {
        const next = pendingWork(db).find((w) => !tried.has(w.ean));
        if (!next || counts.products >= maxProducts) break;
        tried.add(next.ean);
        counts.products += 1;
        const r = await runOne(next.ean);
        counts[r.ok ? 'ok' : 'failed'] += 1;
      }
      return { result: counts.failed && !counts.ok ? 'failed' : 'ok', counts };
    });
  } finally {
    release();
  }
}

module.exports = { runBatch, runMatcherFor, LOCK };
