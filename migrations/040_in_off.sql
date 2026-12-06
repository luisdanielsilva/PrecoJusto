-- Was the product found in Open Food Facts? 1 = yes, 0 = no (the products to send them later), NULL = not checked
-- yet (Open Food Facts didn't answer). Worked out from off_status, so it can never disagree with it.
ALTER TABLE products ADD COLUMN in_off INTEGER GENERATED ALWAYS AS (CASE off_status WHEN 'found' THEN 1 WHEN 'not_found' THEN 0 END) VIRTUAL;
