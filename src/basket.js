// Each person's usual basket: bought at least twice in the last 90 days, plus manual adds, minus manual removals.
function usualBasket(db, userId, { today, minTimes = 2, days = 90 } = {}) {
  const since = new Date(new Date(`${today}T12:00:00Z`).getTime() - days * 86400000).toISOString().slice(0, 10);
  const bought = db.prepare(`
    SELECT ean, COUNT(*) AS times, MAX(day) AS last_day FROM purchases
    WHERE user_id = ? AND deleted_at IS NULL AND day > ? GROUP BY ean HAVING COUNT(*) >= ?`).all(userId, since, minTimes);
  const overrides = new Map(db.prepare('SELECT ean, action FROM usual_basket_overrides WHERE user_id = ?').all(userId).map((o) => [o.ean, o.action]));
  const items = new Map();
  for (const b of bought) if (overrides.get(b.ean) !== 'remove') items.set(b.ean, { ean: b.ean, times: b.times, last_day: b.last_day, source: 'auto' });
  for (const [ean, action] of overrides) if (action === 'add' && !items.has(ean)) items.set(ean, { ean, times: 0, last_day: null, source: 'manual' });
  const product = db.prepare('SELECT name, brand, quantity, image_url FROM products WHERE ean = ?');
  // What each item cost you in the same window: total, average and the last price paid.
  const spend = db.prepare(`SELECT COALESCE(SUM(price_cents), 0) AS spent_cents, CAST(ROUND(AVG(price_cents)) AS INTEGER) AS avg_cents,
      (SELECT price_cents FROM purchases WHERE user_id = ? AND ean = ? AND deleted_at IS NULL ORDER BY day DESC, id DESC LIMIT 1) AS last_cents
    FROM purchases WHERE user_id = ? AND ean = ? AND deleted_at IS NULL AND day > ?`);
  // Most bought first, then what costs you most.
  return [...items.values()].map((i) => ({ ...i, ...product.get(i.ean), ...spend.get(userId, i.ean, userId, i.ean, since) }))
    .sort((a, b) => b.times - a.times || b.spent_cents - a.spent_cents || (a.name || '').localeCompare(b.name || '', 'pt'));
}

// The recurring spend: what the basket's items cost you in the window, and that pace per month (30 days).
function basketSpend(items, { days = 90 } = {}) {
  const spent = items.reduce((s, i) => s + (i.spent_cents || 0), 0);
  return { days, spent_cents: spent, per_month_cents: Math.round((spent * 30) / days) };
}

function setBasketItem(db, userId, ean, action) {
  db.prepare(`INSERT INTO usual_basket_overrides (user_id, ean, action) VALUES (?, ?, ?)
    ON CONFLICT (user_id, ean) DO UPDATE SET action = excluded.action, changed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`).run(userId, ean, action);
}

module.exports = { usualBasket, setBasketItem, basketSpend };
