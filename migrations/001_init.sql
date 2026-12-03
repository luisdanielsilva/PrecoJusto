-- 001: the four tables Part 1 starts with (see PLAN.md, Data Model).
-- Money is stored in integer cents. Dates are 'YYYY-MM-DD' (Lisbon), times ISO 8601 UTC.

CREATE TABLE users (
  id              INTEGER PRIMARY KEY,
  name            TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  tailscale_login TEXT UNIQUE,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE stores (
  id         TEXT PRIMARY KEY,            -- OpenStreetMap id, e.g. 'node/123' or 'way/456'
  chain      TEXT NOT NULL,
  name       TEXT NOT NULL,
  city       TEXT,
  lat        REAL NOT NULL,
  lon        REAL NOT NULL,
  address    TEXT,
  outline    TEXT,                        -- GeoJSON, filled in Part 2
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE products (
  ean            TEXT PRIMARY KEY CHECK (length(ean) IN (8, 13) AND ean NOT GLOB '*[^0-9]*'),
  name           TEXT,
  brand          TEXT,
  quantity       TEXT,
  category       TEXT,
  image_url      TEXT,
  nutriscore     TEXT,
  off_status     TEXT NOT NULL DEFAULT 'unknown' CHECK (off_status IN ('unknown', 'found', 'not_found')),
  off_checked_at TEXT,
  name_source    TEXT CHECK (name_source IN ('off', 'user')),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE purchases (
  id          INTEGER PRIMARY KEY,
  client_id   TEXT NOT NULL UNIQUE,       -- made on the phone, so an offline save is stored once
  user_id     INTEGER NOT NULL REFERENCES users(id),
  ean         TEXT NOT NULL REFERENCES products(ean),
  store_id    TEXT NOT NULL REFERENCES stores(id),
  price_cents INTEGER NOT NULL CHECK (typeof(price_cents) = 'integer' AND price_cents > 0),
  day         TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  deleted_at  TEXT
);

CREATE INDEX purchases_ean_day ON purchases (ean, day);
CREATE INDEX purchases_user_day ON purchases (user_id, day);
