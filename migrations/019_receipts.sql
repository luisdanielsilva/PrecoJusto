-- 019: receipts read from a photo. The photo itself is never stored; only these lines are.
CREATE TABLE receipts (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  chain       TEXT,
  store_name  TEXT,
  store_id    TEXT REFERENCES stores(id),
  day         TEXT,
  total_cents INTEGER,
  status      TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review', 'saved', 'discarded')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE TABLE receipt_lines (
  id          INTEGER PRIMARY KEY,
  receipt_id  INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  text        TEXT NOT NULL,
  quantity    REAL,
  price_cents INTEGER NOT NULL,
  ean         TEXT,
  purchase_id INTEGER
);
