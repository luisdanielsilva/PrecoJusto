-- 020: what a receipt line means at each chain ("LEITE MG MIM 1L" at Continente = EAN …), learned from confirmations.
CREATE TABLE receipt_line_map (
  chain        TEXT NOT NULL,
  line_key     TEXT NOT NULL,      -- normalised line text
  ean          TEXT NOT NULL REFERENCES products(ean),
  confirmed_by INTEGER,
  times        INTEGER NOT NULL DEFAULT 1,
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (chain, line_key)
);
