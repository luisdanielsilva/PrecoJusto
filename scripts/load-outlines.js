#!/usr/bin/env node
// Store outlines for the GPS-inside-the-store check (#77, #120). Data © OpenStreetMap contributors, ODbL.
const { openDb, migrate } = require('../src/db');
const { loadOutlines } = require('../src/outlines');

(async () => {
  const db = openDb();
  migrate(db);
  try {
    const r = await loadOutlines(db);
    const share = Math.round(((r.way + r.building + r.near) / r.stores) * 100);
    console.log(`outlines: ${r.stores} stores — ${r.way} own shape, ${r.building} building found, ${r.near} building next to the point, ${r.fallback} 50 m circle (${share}% real outlines)`);
  } catch (err) {
    console.error(`load-outlines FAILED, nothing changed: ${err.message}`);
    process.exitCode = 1;
  } finally { db.close(); }
})();
