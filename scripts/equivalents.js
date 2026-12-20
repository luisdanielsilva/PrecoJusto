#!/usr/bin/env node
// Daily: the AI compares new pairs of own-brand products from different chains and sends the likely ones to the owner
// (Telegram buttons, Cursor webhook with signed links, the app's Equivalentes page). Does nothing while the AI is off.
const path = require('node:path');
const { openDb, migrate } = require('../src/db');
const { recordJob, takeLock } = require('../src/jobs');
const { aiOn, photoReader } = require('../src/ai');
const { proposeEquivalents } = require('../src/equivalents');

const release = takeLock(path.join(__dirname, '..', 'data', 'locks', 'equivalents.lock'));
if (!release) { console.log('another run holds the lock'); process.exit(0); }
const db = openDb();
migrate(db);
recordJob(db, 'equivalents', async () => {
  if (!aiOn()) return { result: 'skipped', note: 'AI is off (no provider key or cap)' };
  const r = await proposeEquivalents(db, { client: photoReader() });
  return { result: r.asked ? 'ok' : 'skipped', counts: { asked: r.asked, proposed: r.proposed }, note: r.skipped || (r.asked ? null : 'no new pairs') };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => { db.close(); release(); });
