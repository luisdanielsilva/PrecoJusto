// Weekly median of VERIFIED prices per product, chain and city — the base of every community screen.
// Stores without a city tag are in the Braga area we load (#12), so they count as Braga.
const { median } = require('../public/js/stats.mjs');
const { isoWeek } = require('./emails/send-weekly');

const DEFAULT_CITY = 'Braga';

function weeklyMedians(db, { ean, chain = null, city = null, since = '2000-01-01' } = {}) {
  const rows = db.prepare(`
    SELECT p.day, p.price_cents, s.chain, COALESCE(s.city, ?) AS city
    FROM purchases p JOIN stores s ON s.id = p.store_id
    WHERE p.ean = ? AND p.status = 'verified' AND p.deleted_at IS NULL AND p.day >= ?
      AND (? IS NULL OR s.chain = ?) AND (? IS NULL OR COALESCE(s.city, ?) = ?)`)
    .all(DEFAULT_CITY, ean, since, chain, chain, city, DEFAULT_CITY, city);
  const groups = new Map();
  for (const r of rows) {
    const key = `${isoWeek(r.day)}|${r.chain}|${r.city}`;
    if (!groups.has(key)) groups.set(key, { week: isoWeek(r.day), chain: r.chain, city: r.city, prices: [] });
    groups.get(key).prices.push(r.price_cents);
  }
  return [...groups.values()]
    .map((g) => ({ week: g.week, chain: g.chain, city: g.city, median_cents: median(g.prices), n: g.prices.length }))
    .sort((a, b) => a.week.localeCompare(b.week) || a.chain.localeCompare(b.chain));
}

module.exports = { weeklyMedians, DEFAULT_CITY };
