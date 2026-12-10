#!/usr/bin/env node
// Daily: delete label photos whose time is up. Logged in job_runs.
const { openDb, migrate } = require('../src/db');
const { deleteDuePhotos } = require('../src/photo-cleanup');
const { recordJob } = require('../src/jobs');

const db = openDb();
migrate(db);
recordJob(db, 'photo-cleanup', async () => {
  const r = deleteDuePhotos(db);
  return { result: r.deleted ? 'ok' : 'skipped', counts: r };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
