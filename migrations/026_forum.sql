-- 026: threads and posts — deal comments (#110), the general forum (#111) and the bot's threads (#113).
CREATE TABLE threads (
  id         INTEGER PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('deal', 'forum')),
  deal_id    INTEGER UNIQUE REFERENCES deals(id) ON DELETE CASCADE,
  title      TEXT,
  user_id    INTEGER REFERENCES users(id),
  is_bot     INTEGER NOT NULL DEFAULT 0,
  hidden     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  last_post_at TEXT
);
CREATE TABLE posts (
  id         INTEGER PRIMARY KEY,
  thread_id  INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id    INTEGER REFERENCES users(id),
  body       TEXT NOT NULL,
  is_bot     INTEGER NOT NULL DEFAULT 0,
  hidden     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX posts_thread ON posts (thread_id, created_at);
