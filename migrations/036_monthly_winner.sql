-- #123: the top contributor of each month during the boost. Proposed by the job, approved by the owner by hand.
CREATE TABLE monthly_winner (
  month        TEXT PRIMARY KEY,            -- YYYY-MM
  boost_id     INTEGER NOT NULL REFERENCES boost(id),
  user_id      INTEGER NOT NULL REFERENCES users(id),
  points       INTEGER NOT NULL,
  prize_cents  INTEGER NOT NULL,
  proposed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  approved_at  TEXT,
  approved_by  INTEGER REFERENCES users(id),
  paid_at      TEXT
);
