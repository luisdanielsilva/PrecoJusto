-- 044: fixed forum channels (owner, 2026-12-06), and "Promoções a Decorrer": promotion announcements that every user
-- then sees in turn on the Comunidade tab. Each one is on air from on_air_at to off_air_at: 1 hour, or until the next
-- one, but never under 1 minute (a burst of announcements queues up, a minute each).
CREATE TABLE forum_channels (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  about    TEXT,
  kind     TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'promos')),
  position INTEGER NOT NULL DEFAULT 0
);
INSERT INTO forum_channels (id, name, about, kind, position) VALUES
  ('promocoes', 'Promoções a Decorrer', 'Promoções que viste numa loja: produto, promoção, preço normal e preço em promoção.', 'promos', 1),
  ('geral', 'Geral', 'Conversa sobre preços, lojas e a app.', 'chat', 2);

ALTER TABLE threads ADD COLUMN channel TEXT REFERENCES forum_channels(id);
UPDATE threads SET channel = 'geral' WHERE kind = 'forum';

CREATE TABLE promo_posts (
  thread_id    INTEGER PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
  product      TEXT NOT NULL,
  store_id     TEXT NOT NULL REFERENCES stores(id),
  promo        TEXT,
  normal_cents INTEGER CHECK (normal_cents IS NULL OR normal_cents > 0),
  promo_cents  INTEGER CHECK (promo_cents IS NULL OR promo_cents > 0),
  discount_pct INTEGER CHECK (discount_pct IS NULL OR discount_pct BETWEEN 1 AND 95),
  on_air_at    INTEGER NOT NULL, -- ms
  off_air_at   INTEGER NOT NULL  -- ms
);
CREATE INDEX promo_posts_air ON promo_posts (on_air_at);
