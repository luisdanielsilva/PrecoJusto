// Stores one online price: at most one per product, chain and day (a rerun the same day overwrites it).
// promo = 1 when a struck-through old price exists and is higher than today's price.
function recordOnlinePrice(db, { ean, chain, day, price_cents, old_price_cents = null, promo_until = null, source }) {
  const promo = Number.isInteger(old_price_cents) && old_price_cents > price_cents ? 1 : 0;
  db.prepare(`INSERT INTO online_prices (ean, chain, day, price_cents, old_price_cents, promo, promo_until, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (ean, chain, day) DO UPDATE SET price_cents = excluded.price_cents, old_price_cents = excluded.old_price_cents,
      promo = excluded.promo, promo_until = excluded.promo_until, source = excluded.source`)
    .run(ean, chain, day, price_cents, promo ? old_price_cents : null, promo, promo ? promo_until : null, source);
  return { promo };
}

module.exports = { recordOnlinePrice };
