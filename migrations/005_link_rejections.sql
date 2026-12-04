-- 005: matches a person said were wrong. The matcher may never propose the same product again.
CREATE TABLE link_rejections (
  ean         TEXT NOT NULL,
  chain       TEXT NOT NULL,
  pid         TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  rejected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (ean, chain, pid)
);
