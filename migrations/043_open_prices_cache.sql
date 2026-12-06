-- Open Prices answers by barcode, kept for a few hours: the service takes 15-20 s per search, so it is fetched in
-- the background when a product is scanned and read from here when its page opens.
CREATE TABLE open_prices_cache (
  ean         TEXT PRIMARY KEY,
  fetched_at  INTEGER NOT NULL, -- ms since epoch
  result_json TEXT NOT NULL
);
