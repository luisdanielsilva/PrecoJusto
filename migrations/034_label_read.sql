-- #121: the price read from the shelf-label photo, and whether it matches the typed price.
ALTER TABLE purchases ADD COLUMN label_read_cents INTEGER;
ALTER TABLE purchases ADD COLUMN label_check TEXT; -- NULL (not read yet) | 'match' | 'mismatch' | 'unreadable'
