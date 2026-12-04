-- 031: the 500 € boost (Braga). Started by the owner with an end date; nothing is paid outside its dates or beyond its budget.
CREATE TABLE boost (
  id              INTEGER PRIMARY KEY,
  city            TEXT NOT NULL,
  starts          TEXT NOT NULL,
  ends            TEXT NOT NULL,
  gaps_cents      INTEGER NOT NULL DEFAULT 30000,   -- 300 € for first prices of product × store
  prize_cents     INTEGER NOT NULL DEFAULT 15000,   -- 150 € top contributor (6 × 25 €)
  reserve_cents   INTEGER NOT NULL DEFAULT 5000,    -- 50 € fees and disputes
  per_price_cents INTEGER NOT NULL DEFAULT 5,
  pro_cents       INTEGER NOT NULL DEFAULT 8
);
