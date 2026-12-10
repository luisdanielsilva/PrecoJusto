-- The Telegram "new product" message goes out once, with the product's first saved price (owner, 2026-12-10):
-- a product nobody has priced is never announced. Products that already have a price count as announced.
ALTER TABLE products ADD COLUMN announced_at TEXT;
UPDATE products SET announced_at = created_at WHERE EXISTS (SELECT 1 FROM purchases u WHERE u.ean = products.ean);
