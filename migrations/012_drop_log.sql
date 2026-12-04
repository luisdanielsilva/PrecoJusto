-- 012: price drops already reported, so the same drop is never emailed twice.
CREATE TABLE drop_log (
  user_id     INTEGER NOT NULL REFERENCES users(id),
  ean         TEXT NOT NULL,
  chain       TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  day         TEXT NOT NULL,
  PRIMARY KEY (user_id, ean, chain, day)
);
