// Price statistics, shared by the phone and the tests. Prices in cents, days as 'YYYY-MM-DD'.

const addDays = (day, n) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

// Paid prices (both users, deleted ones already excluded by the server): last, lowest, average of the last 12 months.
export function paidStats(purchases, today) {
  if (!purchases || !purchases.length) return null;
  const sorted = [...purchases].sort((a, b) => (b.day.localeCompare(a.day)) || (b.id - a.id));
  const last = sorted[0];
  const yearAgo = addDays(today, -365);
  const recent = sorted.filter((p) => p.day > yearAgo);
  const lowest = sorted.reduce((m, p) => (p.price_cents < m.price_cents ? p : m), sorted[0]);
  const average = recent.length ? Math.round(recent.reduce((s, p) => s + p.price_cents, 0) / recent.length) : null;
  return {
    last: { price_cents: last.price_cents, day: last.day, store_name: last.store_name },
    lowest: { price_cents: lowest.price_cents, day: lowest.day, store_name: lowest.store_name },
    average_12m: average,
    count_12m: recent.length,
  };
}

export const median = (values) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

// Trend for one chain: the latest online price (from the last 2 days) vs the median 150–210 days ago.
// Promotion days are left out of the median; fewer than 5 prices in that window → not enough history.
export function trend(history, chain, today) {
  const rows = (history || []).filter((h) => h.chain === chain).sort((a, b) => a.day.localeCompare(b.day));
  const latest = rows.at(-1);
  if (!latest || latest.day < addDays(today, -1)) return { status: 'no_current_price' };
  const from = addDays(today, -210);
  const to = addDays(today, -150);
  const past = rows.filter((h) => h.day >= from && h.day <= to && !h.promo).map((h) => h.price_cents);
  if (past.length < 5) return { status: 'not_enough_history', current_cents: latest.price_cents, samples: past.length };
  const before = median(past);
  const pct = Math.round(((latest.price_cents - before) / before) * 1000) / 10;
  return { status: 'ok', current_cents: latest.price_cents, before_cents: before, pct, direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'same' };
}

export { addDays };
