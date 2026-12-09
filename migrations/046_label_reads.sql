-- One AI read per shelf label (owner, 2026-12-09): what "Fotografar etiqueta" read is kept, keyed by the photo's SHA-256,
-- until the same photo arrives as a price's label photo; then it is used for the price check instead of a second read.
-- Kept at most a day. The read comes from the server, never from the phone, so it can't be faked to verify a price.
CREATE TABLE label_reads (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sha256     TEXT NOT NULL,
  result     TEXT NOT NULL,  -- the reader's parsed answer (JSON)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, sha256)
);
