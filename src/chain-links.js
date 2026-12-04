// One row per product and tracked chain. New products start as 'pending' for the matcher.
const DEFAULT_CHAINS = ['Continente', 'Pingo Doce'];

function trackedChains(env = process.env) {
  return (env.TRACKED_CHAINS || DEFAULT_CHAINS.join(',')).split(',').map((c) => c.trim()).filter(Boolean);
}

function addPendingLinks(db, ean, chains = trackedChains()) {
  const stmt = db.prepare("INSERT OR IGNORE INTO chain_links (ean, chain, status) VALUES (?, ?, 'pending')");
  db.transaction(() => { for (const c of chains) stmt.run(ean, c); })();
}

// The matcher's work list: new links, plus matched links that keep failing in the daily tracker.
function pendingWork(db, { failLimit = 2 } = {}) {
  return db.prepare(`
    SELECT l.ean, l.chain, l.status, l.fail_count, l.last_error, l.pid, l.url,
           p.name, p.brand, p.quantity
    FROM chain_links l JOIN products p ON p.ean = l.ean
    WHERE l.status = 'pending' OR (l.status = 'matched' AND l.fail_count >= ?)
    ORDER BY l.updated_at, l.ean, l.chain`).all(failLimit);
}

// Wired to scans: a new product immediately gets its pending rows (synchronous, before the answer is sent).
function attachChainLinks(events, db, chains) {
  events.on('product:created', (product) => addPendingLinks(db, product.ean, chains));
}

module.exports = { trackedChains, addPendingLinks, pendingWork, attachChainLinks, DEFAULT_CHAINS };
