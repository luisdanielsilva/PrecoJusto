// Receipt line text → product, per chain. Learned when a person confirms a line; then the same line maps by itself.
const lineKey = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

function learnLine(db, chain, text, ean, userId) {
  if (!chain || !lineKey(text)) return;
  db.prepare(`INSERT INTO receipt_line_map (chain, line_key, ean, confirmed_by) VALUES (?, ?, ?, ?)
    ON CONFLICT (chain, line_key) DO UPDATE SET ean = excluded.ean, confirmed_by = excluded.confirmed_by,
      times = CASE WHEN receipt_line_map.ean = excluded.ean THEN receipt_line_map.times + 1 ELSE 1 END,
      updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`).run(chain, lineKey(text), ean, userId);
}

function knownEan(db, chain, text) {
  if (!chain) return null;
  return db.prepare('SELECT ean FROM receipt_line_map WHERE chain = ? AND line_key = ?').pluck().get(chain, lineKey(text)) || null;
}

// Fills in the EANs already known for a receipt's lines.
function applyKnownLines(db, receiptId) {
  const rec = db.prepare('SELECT chain FROM receipts WHERE id = ?').get(receiptId);
  let filled = 0;
  for (const l of db.prepare('SELECT id, text FROM receipt_lines WHERE receipt_id = ? AND ean IS NULL').all(receiptId)) {
    const ean = knownEan(db, rec && rec.chain, l.text);
    if (ean) { db.prepare('UPDATE receipt_lines SET ean = ? WHERE id = ?').run(ean, l.id); filled += 1; }
  }
  return filled;
}

module.exports = { lineKey, learnLine, knownEan, applyKnownLines };
