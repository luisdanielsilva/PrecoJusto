// Online vs shelf: every paid price at a chain that also has an online price for that product on the same day.
function onlineVsShelf(db) {
  const pairs = db.prepare(`
    SELECT p.ean, pr.name, s.chain, p.day, p.price_cents AS paid, o.price_cents AS online, o.promo, p.prefill_accepted
    FROM purchases p
    JOIN stores s ON s.id = p.store_id
    JOIN online_prices o ON o.ean = p.ean AND o.chain = s.chain AND o.day = p.day
    JOIN products pr ON pr.ean = p.ean
    WHERE p.deleted_at IS NULL
    ORDER BY p.day`).all().map((r) => ({ ...r, diff: r.paid - r.online, pct: Math.round(((r.paid - r.online) / r.online) * 1000) / 10 }));
  const n = pairs.length;
  const equal = pairs.filter((p) => p.diff === 0).length;
  const summary = {
    pairs: n,
    equal_share: n ? Math.round((equal / n) * 1000) / 10 : null,
    avg_diff_cents: n ? Math.round(pairs.reduce((s, p) => s + p.diff, 0) / n) : null,
    avg_abs_pct: n ? Math.round((pairs.reduce((s, p) => s + Math.abs(p.pct), 0) / n) * 10) / 10 : null,
    differing_share: n ? Math.round(((n - equal) / n) * 1000) / 10 : null,
  };
  const worst = [...pairs].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 5);
  return { summary, worst, pairs, enough: n >= 30, warn: n >= 30 && summary.differing_share > 20 };
}

module.exports = { onlineVsShelf };
