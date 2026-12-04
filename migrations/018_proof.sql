-- 018: Part 2 shared pool. Every price says how it is backed, and whether it is verified.
ALTER TABLE purchases ADD COLUMN proof TEXT NOT NULL DEFAULT 'typed' CHECK (proof IN ('typed', 'label_photo', 'receipt', 'online'));
ALTER TABLE purchases ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'flagged'));
ALTER TABLE purchases ADD COLUMN photo_path TEXT;
ALTER TABLE purchases ADD COLUMN photo_delete_after TEXT;
ALTER TABLE purchases ADD COLUMN verified_at TEXT;
ALTER TABLE purchases ADD COLUMN status_reason TEXT;
CREATE INDEX purchases_status ON purchases (status);
