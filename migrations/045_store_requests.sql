-- "Pedido na loja" (owner, 2026-12-07, #234): someone saving prices inside a store is asked to update a few products of
-- their city's basket whose last price there is old. Done before leaving the store (OPEN_MS): 5 points each.
CREATE TABLE store_requests (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  store_id   TEXT NOT NULL REFERENCES stores(id),
  day        TEXT NOT NULL,
  created_at INTEGER NOT NULL,  -- ms
  expires_at INTEGER NOT NULL,  -- ms
  UNIQUE (user_id, store_id, day)
);
CREATE TABLE store_request_items (
  request_id       INTEGER NOT NULL REFERENCES store_requests(id) ON DELETE CASCADE,
  ean              TEXT NOT NULL REFERENCES products(ean),
  last_day         TEXT NOT NULL,
  done_purchase_id INTEGER REFERENCES purchases(id),
  PRIMARY KEY (request_id, ean)
);
CREATE INDEX store_requests_user ON store_requests (user_id, expires_at);
