-- 032: invited professional scanners (#120).
ALTER TABLE users ADD COLUMN is_pro INTEGER NOT NULL DEFAULT 0;
