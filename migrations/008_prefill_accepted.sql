-- 008: did the person save the online price exactly as prefilled? (measures online vs shelf, #55)
ALTER TABLE purchases ADD COLUMN prefill_accepted INTEGER CHECK (prefill_accepted IN (0, 1));
