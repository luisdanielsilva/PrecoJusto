-- 014: failure alerts already sent, so a job failing all day sends one email, not twenty.
CREATE TABLE ops_alerts (
  unit    TEXT NOT NULL,
  day     TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (unit, day)
);
