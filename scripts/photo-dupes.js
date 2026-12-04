#!/usr/bin/env node
// Spot check for #122: lists the label photos marked as duplicates, with their distance to the original (out of 256).
// If real photos of DIFFERENT labels show up here, raise the bar with PHOTO_DUP_BITS in .env (default 40).
const { openDb, migrate } = require('../src/db');
const { photoDistance } = require('../src/photo-hash');

const db = openDb();
migrate(db);
const rows = db.prepare(`SELECT d.id, d.user_id, d.ean, d.day, d.photo_hash, o.id AS orig, o.user_id AS orig_user, o.ean AS orig_ean, o.photo_hash AS orig_hash
  FROM purchases d JOIN purchases o ON o.id = d.photo_dupe_of ORDER BY d.id DESC LIMIT 200`).all();
for (const r of rows) console.log(`#${r.id} (user ${r.user_id}, ${r.ean}, ${r.day}) = #${r.orig} (user ${r.orig_user}, ${r.orig_ean}) distance ${photoDistance(r.photo_hash, r.orig_hash)}`);
if (!rows.length) console.log('no duplicate photos');
db.close();
