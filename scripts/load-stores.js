#!/usr/bin/env node
// Loads Braga-area supermarkets from OpenStreetMap into the stores table.
// A network failure leaves the existing list untouched.
const { openDb, migrate } = require('../src/db');
const { fetchOverpass, parseOverpass, upsertStores } = require('../src/stores');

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
    const { received, added } = upsertStores(db, rows);
    const byChain = db.prepare('SELECT chain, COUNT(*) n FROM stores GROUP BY chain ORDER BY n DESC').all();
    console.log(`load-stores: ${received} stores received, ${added} new`);
    console.log(byChain.map((r) => `  ${r.chain}: ${r.n}`).join('\n'));
  } finally {
    db.close();
  }
})();
