#!/usr/bin/env node
// Daily: delete label photos whose time is up, and products nobody priced within a day (src/unpriced.js).
// Logged in job_runs.
const { openDb, migrate } = require('../src/db');
const { deleteDuePhotos } = require('../src/photo-cleanup');
const { deleteUnpricedProducts } = require('../src/unpriced');
const { recordJob } = require('../src/jobs');

const db = openDb();
migrate(db);
recordJob(db, 'photo-cleanup', async () => {
  const r = deleteDuePhotos(db);
  const u = deleteUnpricedProducts(db);
  return { result: r.deleted || u.deleted ? 'ok' : 'skipped', counts: { deleted: r.deleted, unpriced_products: u.deleted } };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
