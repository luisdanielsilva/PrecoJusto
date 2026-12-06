// Each person's usual basket: their top 20 products bought at least twice, EVER (owner, 2026-12-06): over time it
// becomes the person's typical, regular basket. `days` limits it to a window (null = all time); the spend figures
// always cover the last `spendDays`. (Manual adds and removals are no longer offered in the app, migration 041; the
// engine still honours them.)
const dayBefore = (today, days) => new Date(new Date(`${today}T12:00:00Z`).getTime() - days * 86400000).toISOString().slice(0, 10);
function usualBasket(db, userId, { today, minTimes = 2, days = null, spendDays = 90, limit = 20 } = {}) {
  const from = days ? dayBefore(today, days) : '0000-00-00';
  const since = dayBefore(today, spendDays);
  const bought = db.prepare(`
    SELECT ean, COUNT(*) AS times, MAX(day) AS last_day FROM purchases
    WHERE user_id = ? AND deleted_at IS NULL AND day > ? GROUP BY ean HAVING COUNT(*) >= ?`).all(userId, from, minTimes);
  const overrides = new Map(db.prepare('SELECT ean, action FROM usual_basket_overrides WHERE user_id = ?').all(userId).map((o) => [o.ean, o.action]));
  const items = new Map();
  for (const b of bought) if (overrides.get(b.ean) !== 'remove') items.set(b.ean, { ean: b.ean, times: b.times, last_day: b.last_day, source: 'auto' });
  for (const [ean, action] of overrides) if (action === 'add' && !items.has(ean)) items.set(ean, { ean, times: 0, last_day: null, source: 'manual' });
  const product = db.prepare('SELECT name, brand, quantity, image_url FROM products WHERE ean = ?');
  // What each item cost you in the last spendDays: total, average; and the last price paid.
  const spend = db.prepare(`SELECT COALESCE(SUM(price_cents), 0) AS spent_cents, CAST(ROUND(AVG(price_cents)) AS INTEGER) AS avg_cents,
      (SELECT price_cents FROM purchases WHERE user_id = ? AND ean = ? AND deleted_at IS NULL ORDER BY day DESC, id DESC LIMIT 1) AS last_cents
    FROM purchases WHERE user_id = ? AND ean = ? AND deleted_at IS NULL AND day > ?`);
  // Most bought first, then what costs you most.
  return [...items.values()].map((i) => ({ ...i, ...product.get(i.ean), ...spend.get(userId, i.ean, userId, i.ean, since) }))
    .sort((a, b) => b.times - a.times || b.spent_cents - a.spent_cents || (a.name || '').localeCompare(b.name || '', 'pt'))
    .slice(0, limit);
}

// The target price of each basket item: the cheapest ever found, by you (store and day) or in a verified community
// price (chain only: never who, which shop or when), against your most recent price.
function basketTargets(db, userId, items) {
  const mineMin = db.prepare(`SELECT p.price_cents, p.day, s.name AS store FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.user_id = ? AND p.ean = ? AND p.deleted_at IS NULL ORDER BY p.price_cents, p.day DESC LIMIT 1`);
  const communityMin = db.prepare(`SELECT p.price_cents, s.chain FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.ean = ? AND p.user_id <> ? AND p.status = 'verified' AND p.deleted_at IS NULL ORDER BY p.price_cents LIMIT 1`);
  const last = db.prepare(`SELECT p.price_cents, p.day, s.name AS store FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.user_id = ? AND p.ean = ? AND p.deleted_at IS NULL ORDER BY p.day DESC, p.created_at DESC, p.id DESC LIMIT 1`);
  // Where to buy it: the most recent price at each chain, yours or a verified community one (chain and day only).
  const chainPrices = db.prepare(`
    SELECT chain, price_cents, day, mine FROM (
      SELECT CASE WHEN s.chain = 'other' THEN s.name ELSE s.chain END AS chain, p.price_cents, p.day, p.user_id = ? AS mine,
             ROW_NUMBER() OVER (PARTITION BY CASE WHEN s.chain = 'other' THEN s.name ELSE s.chain END ORDER BY p.day DESC, p.created_at DESC, p.id DESC) AS rn
      FROM purchases p JOIN stores s ON s.id = p.store_id
      WHERE p.ean = ? AND p.deleted_at IS NULL AND (p.user_id = ? OR p.status = 'verified'))
    WHERE rn = 1`);
  return items.map((i) => {
    const mine = mineMin.get(userId, i.ean);
    const others = communityMin.get(i.ean, userId);
    const recent = last.get(userId, i.ean);
    let target = null;
    if (mine) target = { price_cents: mine.price_cents, source: 'mine', store: mine.store, day: mine.day };
    if (others && (!target || others.price_cents < target.price_cents)) target = { price_cents: others.price_cents, source: 'community', chain: others.chain };
    const diff = target && recent ? recent.price_cents - target.price_cents : null;
    return { ...i, target, recent: recent || null, chains: chainPrices.all(userId, i.ean, userId).sort((a, b) => a.price_cents - b.price_cents), diff_cents: diff, diff_pct: diff != null && target.price_cents ? Math.round((diff / target.price_cents) * 1000) / 10 : null };
  });
}

// The whole basket at your most recent prices against the target prices (items that have both).
function basketTotals(items) {
  const both = items.filter((i) => i.recent && i.target);
  const recent = both.reduce((s, i) => s + i.recent.price_cents, 0);
  const target = both.reduce((s, i) => s + i.target.price_cents, 0);
  return { items: both.length, recent_cents: recent, target_cents: target, diff_cents: recent - target, at_target: both.filter((i) => i.diff_cents === 0).length };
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

module.exports = { usualBasket, setBasketItem, basketSpend, basketTargets, basketTotals };
