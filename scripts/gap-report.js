#!/usr/bin/env node
// usage: node scripts/gap-report.js [--days 7]   — matched links with days missing an online price
const { openDb, migrate } = require('../src/db');
const { gapReport } = require('../src/tracker/gaps');
const { todayLisbon } = require('../public/js/format.mjs');

const i = process.argv.indexOf('--days');
const days = i > 0 ? Number(process.argv[i + 1]) : 7;
const db = openDb();
migrate(db);
const { window, rows, complete } = gapReport(db, { days, endDay: todayLisbon() });
console.log(`window ${window[0]} → ${window.at(-1)}, ${rows.length} matched links`);
for (const r of rows.filter((x) => x.missing.length)) {
  console.log(`- ${r.chain} · ${r.name || r.ean}: missing ${r.missing.join(', ')}${r.last_error ? ` (last error: ${r.last_error})` : ''}`);
}
console.log(complete ? 'NO GAPS' : rows.length ? 'GAPS FOUND' : 'no matched links yet');
db.close();
process.exit(complete ? 0 : 1);
