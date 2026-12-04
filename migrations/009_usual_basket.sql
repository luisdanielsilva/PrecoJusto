-- 009: manual changes to each person's usual basket. A removal sticks even after new purchases.
CREATE TABLE usual_basket_overrides (
  user_id    INTEGER NOT NULL REFERENCES users(id),
  ean        TEXT NOT NULL REFERENCES products(ean),
  action     TEXT NOT NULL CHECK (action IN ('add', 'remove')),
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, ean)
);
