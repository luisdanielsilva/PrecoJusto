-- A photo of the package, taken in the app for a product Open Food Facts doesn't know (owner request 2026-12-06).
-- Kept (not deleted like label photos): it shows the product to everyone and may later be sent to Open Food Facts.
ALTER TABLE products ADD COLUMN photo_path TEXT;
ALTER TABLE products ADD COLUMN photo_by INTEGER REFERENCES users(id);
ALTER TABLE products ADD COLUMN photo_at TEXT;
