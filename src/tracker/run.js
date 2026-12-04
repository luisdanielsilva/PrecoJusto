// Daily run: every matched link once, politely; one online price per product, chain and day.
const fs = require('node:fs');
const path = require('node:path');
const { fetchPrice, NO_AUTOMATED_ACCESS } = require('./fetch');
const { recordOnlinePrice } = require('./store');
const { recordJob } = require('../jobs');
const { todayLisbon } = require('../../public/js/format.mjs');

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

function shuffle(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

async function runTracker(db, {
  fetchImpl, sleep = realSleep, cap = Number(process.env.TRACKER_DAILY_CAP || 300), day = todayLisbon(),
  minPauseMs = 4000, maxPauseMs = 12000, random = Math.random, log = () => {},
} = {}) {
  const links = shuffle(db.prepare("SELECT * FROM chain_links WHERE status = 'matched' AND url IS NOT NULL").all()
    .filter((l) => !NO_AUTOMATED_ACCESS.has(l.chain)), random);
  const counts = { links: links.length, ok: 0, failed: 0, skipped: 0, promos: 0, blocked_chains: [] };
  const stopped = new Set();
  let requests = 0;
  const fail = (l, error) => {
    db.prepare('UPDATE chain_links SET fail_count = fail_count + 1, last_error = ?, last_check = ? WHERE ean = ? AND chain = ?')
      .run(error.slice(0, 300), now(), l.ean, l.chain);
    counts.failed += 1;
    log({ ean: l.ean, chain: l.chain, error });
  };

  for (const l of links) {
    if (stopped.has(l.chain) || requests >= cap) { counts.skipped += 1; continue; }
    if (requests > 0) await sleep(minPauseMs + random() * (maxPauseMs - minPauseMs));
    requests += 1;
    const r = await fetchPrice(l.url, { fetchImpl, today: new Date(`${day}T12:00:00Z`) });
    if (r.blocked) {
      // The chain refused us: stop asking it today. Not the product's fault, so no failure is counted.
      stopped.add(l.chain);
      counts.blocked_chains.push(l.chain);
      counts.skipped += 1;
      log({ chain: l.chain, blocked: true, status: r.status });
      continue;
    }
    if (!r.price) { fail(l, r.error || 'no price'); continue; }
    if (r.price.pid && l.pid && String(r.price.pid) !== String(l.pid)) { fail(l, `page shows product ${r.price.pid}, expected ${l.pid}`); continue; }
    const { promo } = recordOnlinePrice(db, { ean: l.ean, chain: l.chain, day, ...r.price, source: 'tracker' });
    db.prepare('UPDATE chain_links SET fail_count = 0, last_error = NULL, last_check = ? WHERE ean = ? AND chain = ?').run(now(), l.ean, l.chain);
    counts.ok += 1;
    counts.promos += promo;
  }
  return counts;
}

async function main() {
  const { openDb, migrate } = require('../db');
  const db = openDb();
  migrate(db);
  const logFile = path.join(__dirname, '..', '..', 'logs', 'tracker.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const { appendLog } = require('../logfile');
  const log = (o) => appendLog(logFile, JSON.stringify({ at: new Date().toISOString(), ...o }));
  try {
    const r = await recordJob(db, 'tracker', async () => {
      const counts = await runTracker(db, { log });
      log({ done: counts });
      const result = counts.links === 0 ? 'skipped' : counts.ok === 0 && (counts.failed > 0 || counts.blocked_chains.length) ? 'failed' : 'ok';
      return { result, counts, note: counts.blocked_chains.length ? `blocked by ${counts.blocked_chains.join(', ')}` : null };
    });
    console.log(JSON.stringify(r));
    return r.result === 'failed' ? 1 : 0;
  } finally {
    db.close();
  }
}

module.exports = { runTracker, main, shuffle };
