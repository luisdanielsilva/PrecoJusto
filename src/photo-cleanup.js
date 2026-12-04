// Deletes label photos whose date has passed (30 days after verification, 60 after upload if never verified).
const fs = require('node:fs');
const path = require('node:path');
const { PHOTO_DIR } = require('./photos');

function deleteDuePhotos(db, { now = new Date(), dir = PHOTO_DIR } = {}) {
  const due = db.prepare('SELECT id, photo_path FROM purchases WHERE photo_path IS NOT NULL AND photo_delete_after <= ?')
    .all(now.toISOString().replace(/\.\d+Z$/, 'Z'));
  let deleted = 0;
  for (const p of due) {
    try { fs.unlinkSync(path.join(dir, path.basename(p.photo_path))); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    // The price stays; only the photo and its path go. `proof` keeps saying it was backed by a photo.
    db.prepare('UPDATE purchases SET photo_path = NULL, photo_delete_after = NULL WHERE id = ?').run(p.id);
    deleted += 1;
  }
  return { deleted };
}

module.exports = { deleteDuePhotos };
