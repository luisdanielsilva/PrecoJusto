-- #122: perceptual hash of each label photo (kept after the photo is deleted: it is not personal), and the earlier
-- purchase whose photo it duplicates. A duplicate counts as a typed price: no label weight, no cents, no label read.
ALTER TABLE purchases ADD COLUMN photo_hash TEXT;
ALTER TABLE purchases ADD COLUMN photo_dupe_of INTEGER;
