-- 028: the points ledger. Every point (and later every cent of the boost) refers to one verified price.
CREATE TABLE points (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  reason      TEXT NOT NULL,
  points      INTEGER NOT NULL,
  cents       INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (purchase_id, reason)
);
CREATE INDEX points_user ON points (user_id, created_at);
