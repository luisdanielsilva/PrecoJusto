-- 022: was the price saved inside the store (store picked by location, #49)? Only those teach "your usual shopping time".
ALTER TABLE purchases ADD COLUMN in_store INTEGER NOT NULL DEFAULT 0 CHECK (in_store IN (0, 1));
