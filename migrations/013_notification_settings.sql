-- 013: which notifications each person wants. Missing row = the default (on).
CREATE TABLE notification_settings (
  user_id    INTEGER NOT NULL REFERENCES users(id),
  channel    TEXT NOT NULL,            -- 'weekly', 'drops'; later 'push', 'near_shop'
  enabled    INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  quiet_from TEXT,                     -- 'HH:MM', used by push (#93)
  quiet_to   TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, channel)
);
