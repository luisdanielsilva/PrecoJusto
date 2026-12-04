#!/usr/bin/env node
// Saturday 08:00: the weekly basket email. Safe to run again: at most one per person per week.
const { openDb, migrate } = require('../src/db');
const { sendWeekly } = require('../src/emails/send-weekly');
const { recordJob } = require('../src/jobs');
const { todayLisbon } = require('../public/js/format.mjs');

const db = openDb();
migrate(db);
recordJob(db, 'weekly-email', async () => {
  const counts = await sendWeekly(db, { today: todayLisbon() });
  return { result: counts.not_sent ? 'failed' : counts.sent ? 'ok' : 'skipped', counts };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
