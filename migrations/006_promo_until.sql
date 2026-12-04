-- 006: when a promotion ends ("Promoção até 07/12"), if the chain says.
ALTER TABLE online_prices ADD COLUMN promo_until TEXT;
