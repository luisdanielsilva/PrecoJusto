-- 030: which brands belong to which chain (own brands). Own-brand prices are kept but earn no cents in the boost.
CREATE TABLE brand_owners (
  brand TEXT PRIMARY KEY COLLATE NOCASE,
  chain TEXT NOT NULL
);
INSERT INTO brand_owners (brand, chain) VALUES
  ('Continente', 'Continente'), ('Continente Seleção', 'Continente'), ('É', 'Continente'), ('Area Viva', 'Continente'),
  ('Pingo Doce', 'Pingo Doce'), ('Pura Vida', 'Pingo Doce'), ('Go Active', 'Pingo Doce'),
  ('Lidl', 'Lidl'), ('Milbona', 'Lidl'), ('Deluxe', 'Lidl'), ('Pilos', 'Lidl'), ('Freshona', 'Lidl'), ('Crownfield', 'Lidl'), ('Chef Select', 'Lidl'),
  ('Aldi', 'Aldi'), ('Milsani', 'Aldi'), ('Gut Bio', 'Aldi'),
  ('Hacendado', 'Mercadona'), ('Deliplus', 'Mercadona'), ('Bosque Verde', 'Mercadona'),
  ('Auchan', 'Auchan'), ('Polegar', 'Auchan'),
  ('Intermarché', 'Intermarché'), ('Pâturages', 'Intermarché'), ('Chabrior', 'Intermarché'),
  ('Minipreço', 'Minipreço'), ('Dia', 'Minipreço');
