#!/usr/bin/env node
// Daily, after the tracker: one email per person with the day's price drops on their usual basket.
const { openDb, migrate } = require('../src/db');
const { sendDrops } = require('../src/emails/drops');
const { recordJob } = require('../src/jobs');
const { todayLisbon } = require('../public/js/format.mjs');

const db = openDb();
migrate(db);
recordJob(db, 'drop-email', async () => {
  const counts = await sendDrops(db, { today: todayLisbon() });
  return { result: counts.not_sent ? 'failed' : counts.sent ? 'ok' : 'skipped', counts };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
