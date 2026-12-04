-- 003: prices read online. At most one per product, chain and day (a rerun overwrites it). Never mixed with paid prices.
CREATE TABLE online_prices (
  ean             TEXT NOT NULL REFERENCES products(ean),
  chain           TEXT NOT NULL,
  day             TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  price_cents     INTEGER NOT NULL CHECK (typeof(price_cents) = 'integer' AND price_cents > 0),
  old_price_cents INTEGER CHECK (old_price_cents IS NULL OR old_price_cents > 0),
  promo           INTEGER NOT NULL DEFAULT 0 CHECK (promo IN (0, 1)),
  source          TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (ean, chain, day)
);
