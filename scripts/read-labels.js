#!/usr/bin/env node
// Every 15 minutes: read the price on new shelf-label photos (#121). Does nothing while label reading is off.
const { openDb, migrate } = require('../src/db');
const { readPendingLabels, labelReadingOn } = require('../src/label-read');
const { recordJob, takeLock } = require('../src/jobs');
const path = require('node:path');

const release = takeLock(path.join(__dirname, '..', 'data', 'locks', 'labels.lock'));
if (!release) { console.log('another run holds the lock'); process.exit(0); }
const db = openDb();
migrate(db);
recordJob(db, 'label-read', async () => {
  if (!labelReadingOn()) return { result: 'skipped', note: 'label reading is off (no API key or cap)' };
  const Anthropic = require('@anthropic-ai/sdk');
  const counts = await readPendingLabels(db, { client: new Anthropic() });
  return { result: counts.read ? 'ok' : 'skipped', counts };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => { db.close(); release(); });
