-- #124: money paid out from the boost ledger. One row per person per month; a balance under 5 € carries over.
CREATE TABLE payouts (
  id          INTEGER PRIMARY KEY,
  month       TEXT NOT NULL,                -- YYYY-MM the report closed
  user_id     INTEGER NOT NULL REFERENCES users(id),
  cents       INTEGER NOT NULL CHECK (cents > 0),
  method      TEXT,                         -- cash / gift card: decided by the owner (not yet)
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  paid_at     TEXT,
  reference   TEXT,
  UNIQUE (month, user_id)
);
