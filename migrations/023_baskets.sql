-- 023: the fixed baskets behind the public basket index (#104–#107).
CREATE TABLE baskets (
  id          INTEGER PRIMARY KEY,
  city        TEXT NOT NULL,
  name        TEXT NOT NULL,
  items       TEXT NOT NULL,          -- JSON [{ean, qty}]
  status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'retired')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  approved_at TEXT
);
