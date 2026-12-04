-- 011: emails sent, so the same email is never sent twice (one weekly email per week, one drop email per day…).
CREATE TABLE email_log (
  id      INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind    TEXT NOT NULL,
  key     TEXT NOT NULL,          -- e.g. the ISO week, or the day
  sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (user_id, kind, key)
);
