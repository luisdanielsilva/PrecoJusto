-- 002: which product at each chain matches a barcode (filled by the matcher, #31–#36).
CREATE TABLE chain_links (
  ean        TEXT NOT NULL REFERENCES products(ean),
  chain      TEXT NOT NULL,
  pid        TEXT,
  url        TEXT,
  name       TEXT,
  size       TEXT,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'matched', 'not_found')),
  note       TEXT,
  fail_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_check TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (ean, chain)
);
CREATE INDEX chain_links_status ON chain_links (status);

-- Products scanned before this migration also need matching.
INSERT OR IGNORE INTO chain_links (ean, chain) SELECT ean, 'Continente' FROM products;
INSERT OR IGNORE INTO chain_links (ean, chain) SELECT ean, 'Pingo Doce' FROM products;
