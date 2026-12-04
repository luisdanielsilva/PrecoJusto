-- 024: community deals (#108–#110), tied to a product and a store, with an end date.
CREATE TABLE deals (
  id          INTEGER PRIMARY KEY,
  ean         TEXT NOT NULL REFERENCES products(ean),
  store_id    TEXT NOT NULL REFERENCES stores(id),
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  ends        TEXT NOT NULL,
  note        TEXT,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  hidden      INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX deals_ends ON deals (ends);
