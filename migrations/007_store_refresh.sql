-- 007: weekly store refresh. A store missing from 3 refreshes in a row is treated as closed (hidden, purchases kept).
ALTER TABLE stores ADD COLUMN missing_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stores ADD COLUMN closed INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0, 1));
