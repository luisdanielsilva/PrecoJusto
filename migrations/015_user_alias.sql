-- 015: accounts for Part 2. Public alias (unique, case-insensitive) and when the person last contributed a verified price.
ALTER TABLE users ADD COLUMN alias TEXT;
ALTER TABLE users ADD COLUMN last_contribution TEXT;
CREATE UNIQUE INDEX users_alias ON users (lower(alias)) WHERE alias IS NOT NULL;
