-- "Contribuidor de topo" given by hand by the owner (scripts/set-top.js), on top of the automatic top 10 %.
ALTER TABLE users ADD COLUMN top_grant INTEGER NOT NULL DEFAULT 0 CHECK (top_grant IN (0, 1));

-- A broad, fixed pt-PT product group from Open Food Facts' category tags (Leite, Café, Azeite…), for comparing chains
-- by category. `category` stays the free-text, most specific OFF category.
ALTER TABLE products ADD COLUMN category_group TEXT;
