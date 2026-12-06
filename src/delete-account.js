// Deleting an account: email, alias, sessions, settings, basket, email history and photos go (package photos of
// products stay, unlinked).
// Prices already shared stay in the pool, moved to an anonymous placeholder user, with nothing linking them to the person.
const ANON_NAME = 'Anónimo';

function anonUserId(db) {
  const row = db.prepare("SELECT id FROM users WHERE name = ? AND email IS NULL AND tailscale_login IS NULL AND alias IS NULL AND id < 0").get(ANON_NAME);
  if (row) return row.id;
  db.prepare('INSERT INTO users (id, name) VALUES (-1, ?)').run(ANON_NAME);
  return -1;
}

// Every table with a user_id column, found from the schema, so a table added later can't be forgotten.
function userTables(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all()
    .filter((t) => db.prepare(`PRAGMA table_info("${t}")`).all().some((c) => c.name === 'user_id'));
}

const KEEP_ANONYMISED = new Set(['purchases']); // community prices: kept, unlinked

function deleteAccount(db, userId) {
  if (userId < 0) throw new Error('not a real account');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u) return { deleted: false };
  const removed = {};
  db.transaction(() => {
    const anon = anonUserId(db);
    if (u.email) db.prepare('DELETE FROM login_tokens WHERE email = ?').run(u.email);
    // Package photos show the product, not the person: they stay, with nothing linking them to who took them.
    removed.product_photos_unlinked = db.prepare('UPDATE products SET photo_by = NULL WHERE photo_by = ?').run(userId).changes;
    for (const t of userTables(db)) {
      if (KEEP_ANONYMISED.has(t)) {
        removed[t] = db.prepare(`UPDATE "${t}" SET user_id = ? WHERE user_id = ?`).run(anon, userId).changes;
      } else {
        removed[t] = db.prepare(`DELETE FROM "${t}" WHERE user_id = ?`).run(userId).changes;
      }
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  })();
  return { deleted: true, removed };
}

module.exports = { deleteAccount, userTables, ANON_NAME };
