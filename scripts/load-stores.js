#!/usr/bin/env node
// Loads Braga-area supermarkets from OpenStreetMap into the stores table.
// A network failure leaves the existing list untouched.
const { openDb, migrate } = require('../src/db');
const { fetchOverpass, parseOverpass, upsertStores, markMissing } = require('../src/stores');
const { recordJob } = require('../src/jobs');

(async () => {
  let json;
  try {
    json = await fetchOverpass();
  } catch (err) {
    console.error(`load-stores FAILED, existing stores kept: ${err.message}`);
    process.exit(1);
  }
  const rows = parseOverpass(json);
  const db = openDb();
  try {
    migrate(db);
    // A suspiciously small answer (a partial outage) must not close half of Braga.
    const known = db.prepare('SELECT COUNT(*) FROM stores WHERE closed = 0').pluck().get();
    if (known > 20 && rows.length < known * 0.5) {
      await recordJob(db, 'stores', async () => ({ result: 'failed', note: `only ${rows.length} stores received (had ${known}); nothing changed` }));
      console.error(`load-stores: only ${rows.length} stores received (had ${known}); nothing changed`);
      process.exitCode = 1;
      return;
    }
    let received; let added; let closed;
    await recordJob(db, 'stores', async () => {
      ({ received, added } = upsertStores(db, rows));
      ({ closed } = markMissing(db, rows.map((r) => r.id)));
      return { counts: { received, added, closed } };
    });
    const byChain = db.prepare('SELECT chain, COUNT(*) n FROM stores GROUP BY chain ORDER BY n DESC').all();
    console.log(`load-stores: ${received} stores received, ${added} new, ${closed} closed`);
    console.log(byChain.map((r) => `  ${r.chain}: ${r.n}`).join('\n'));
  } finally {
    db.close();
  }
})();
