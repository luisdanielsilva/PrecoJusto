-- Own-brand equivalents (owner, 2026-12-20; PLAN.md "Own-brand equivalents"): two own-brand products from different
-- chains that the AI judged the same kind of product. `not_equivalent` = the AI said no (never sent, never asked
-- again); `proposed` = sent to the owner (Telegram buttons, signed links in the Cursor webhook, the admin page);
-- `approved` / `rejected` = the owner's decision. A pair is stored once, with ean_a < ean_b.
CREATE TABLE equivalents (
  id INTEGER PRIMARY KEY,
  ean_a TEXT NOT NULL REFERENCES products(ean),
  ean_b TEXT NOT NULL REFERENCES products(ean),
  status TEXT NOT NULL CHECK (status IN ('not_equivalent', 'proposed', 'approved', 'rejected')),
  confidence TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  reasons TEXT,
  model TEXT,
  proposed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  decided_via TEXT CHECK (decided_via IN ('telegram', 'link', 'app')),
  telegram_message_id INTEGER,
  CHECK (ean_a < ean_b),
  UNIQUE (ean_a, ean_b)
);
CREATE INDEX equivalents_status ON equivalents (status);
