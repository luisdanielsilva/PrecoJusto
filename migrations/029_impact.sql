-- 029: how often a person's prices were shown to others, per month. Only a counter: nothing about who looked.
CREATE TABLE impact (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month   TEXT NOT NULL,
  views   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);
