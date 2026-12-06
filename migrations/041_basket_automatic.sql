-- The basket is now always automatic: your top 20 products bought 2+ times in 90 days (owner decision 2026-12-06).
-- "Juntar" and "Tirar" are gone from the app, so earlier ones would stick with no way to undo them.
DELETE FROM usual_basket_overrides;
