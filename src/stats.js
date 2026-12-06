// Full price statistics for "Contribuidores de topo" and admins. Built only from VERIFIED community prices, and only
// as aggregates: nobody's single purchase (who, where, when) is ever shown. Anything about a single STORE needs at
// least STORE_MIN_PRICES prices from STORE_MIN_PEOPLE people, so one person's shopping can't be read back from it.
// The chains' online prices are not used (owner decision #67).
const { median } = require('../public/js/stats.mjs');
const { isoWeek } = require('./emails/send-weekly');
const { DEFAULT_CITY } = require('./aggregates');

const STORE_MIN_PRICES = 3;
const STORE_MIN_PEOPLE = 2;
const DAY = 86400000;
const dayAgo = (now, days) => new Date(now - days * DAY).toISOString().slice(0, 10);

function verifiedRows(db, { since, ean = null, eans = null }) {
  const rows = db.prepare(`
    SELECT p.ean, p.user_id, p.price_cents, p.day, p.store_id, s.name AS store, s.chain, COALESCE(s.city, ?) AS city, pr.category_group AS category
    FROM purchases p JOIN stores s ON s.id = p.store_id JOIN products pr ON pr.ean = p.ean
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND p.day >= ? AND (? IS NULL OR p.ean = ?)`)
    .all(DEFAULT_CITY, since, ean, ean);
  return eans ? rows.filter((r) => eans.has(r.ean)) : rows;
}

const groupBy = (rows, key) => {
  const m = new Map();
  for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return m;
};

// {n, people, min_cents, median_cents, max_cents}
function summary(rows) {
  const prices = rows.map((r) => r.price_cents);
  return { n: prices.length, people: new Set(rows.map((r) => r.user_id)).size, min_cents: Math.min(...prices), median_cents: median(prices), max_cents: Math.max(...prices) };
}
const enoughForStore = (s) => s.n >= STORE_MIN_PRICES && s.people >= STORE_MIN_PEOPLE;

// One product: the overall spread, each chain and city, each store (when enough), and community deals shared.
function productStats(db, ean, { now = Date.now(), days = 365 } = {}) {
  const since = dayAgo(now, days);
  const rows = verifiedRows(db, { since, ean });
  const deals = db.prepare('SELECT COUNT(*) FROM deals WHERE ean = ? AND hidden = 0 AND created_at >= ?').pluck().get(ean, since);
  if (!rows.length) return { days, overall: null, chains: [], stores: [], stores_hidden: 0, deals };
  const chains = [...groupBy(rows, (r) => `${r.chain}|${r.city}`).values()].map((g) => {
    const lastWeek = g.map((r) => isoWeek(r.day)).sort().at(-1);
    return { chain: g[0].chain, city: g[0].city, ...summary(g), last_week: lastWeek, last_week_median_cents: median(g.filter((r) => isoWeek(r.day) === lastWeek).map((r) => r.price_cents)) };
  }).sort((a, b) => a.median_cents - b.median_cents);
  const storeGroups = [...groupBy(rows, (r) => r.store_id).values()].map((g) => ({ store_id: g[0].store_id, store: g[0].store, chain: g[0].chain, city: g[0].city, ...summary(g) }));
  const stores = storeGroups.filter(enoughForStore).sort((a, b) => a.median_cents - b.median_cents);
  return { days, overall: summary(rows), chains, stores, stores_hidden: storeGroups.length - stores.length, deals };
}

// A price index per group (store, or chain within a category): 100 = the usual price. For each product, the group's
// median against the product's median everywhere; the geometric mean of those ratios. Products sold in only one
// group say nothing about which is cheaper and are left out; so are groups below the privacy threshold.
function priceIndex(rows, keyOf, { minItems = 2 } = {}) {
  const byEan = groupBy(rows, (r) => r.ean);
  const out = new Map();
  for (const [, eanRows] of byEan) {
    const groups = groupBy(eanRows, keyOf);
    if (groups.size < 2) continue;
    const ref = median(eanRows.map((r) => r.price_cents));
    for (const [k, g] of groups) {
      if (!out.has(k)) out.set(k, { logs: [], rows: [] });
      const o = out.get(k);
      o.logs.push(Math.log(median(g.map((r) => r.price_cents)) / ref));
      o.rows.push(...g);
    }
  }
  return [...out].map(([key, o]) => ({ key, sample: o.rows[0], items: o.logs.length, n: o.rows.length, people: new Set(o.rows.map((r) => r.user_id)).size,
    index: Math.round(100 * Math.exp(o.logs.reduce((s, x) => s + x, 0) / o.logs.length) * 10) / 10 }))
    .filter((g) => g.items >= minItems && enoughForStore(g))
    .sort((a, b) => a.index - b.index);
}

const storeRow = (g) => ({ store_id: g.sample.store_id, store: g.sample.store, chain: g.sample.chain, city: g.sample.city, index: g.index, items: g.items });

function storeIndex(db, { now = Date.now(), days = 30, eans = null } = {}) {
  return priceIndex(verifiedRows(db, { since: dayAgo(now, days), eans }), (r) => r.store_id).map(storeRow);
}

// Cheapest chain per product group (Leite, Café, Azeite…: the broad group from Open Food Facts' category tags).
function categoryIndex(db, { now = Date.now(), days = 60 } = {}) {
  const rows = verifiedRows(db, { since: dayAgo(now, days) }).filter((r) => r.category);
  return [...groupBy(rows, (r) => r.category)].map(([category, g]) => ({
    category, chains: priceIndex(g, (r) => r.chain, { minItems: 1 }).map((c) => ({ chain: c.sample.chain, index: c.index, items: c.items })),
  })).filter((c) => c.chains.length >= 2).sort((a, b) => a.category.localeCompare(b.category, 'pt'));
}

// Weekly medians per product, chain and city: the series both movers and the trend are read from.
function weeklyPairs(db, { now, weeks }) {
  const rows = verifiedRows(db, { since: dayAgo(now, weeks * 7 + 7) });
  const pairs = new Map();
  for (const [k, g] of groupBy(rows, (r) => `${r.ean}|${r.chain}|${r.city}`)) {
    const byWeek = new Map([...groupBy(g, (r) => isoWeek(r.day))].map(([w, x]) => [w, median(x.map((r) => r.price_cents))]));
    pairs.set(k, { ean: g[0].ean, chain: g[0].chain, city: g[0].city, weeks: byWeek });
  }
  return pairs;
}

// The biggest rises and drops: each product at each chain, its latest week (in the last 2) against its week before.
function movers(db, { now = Date.now(), limit = 5 } = {}) {
  const recent = new Set([isoWeek(dayAgo(now, 0)), isoWeek(dayAgo(now, 7))]);
  const name = db.prepare('SELECT name, quantity FROM products WHERE ean = ?');
  const changes = [];
  for (const p of weeklyPairs(db, { now, weeks: 8 }).values()) {
    const ws = [...p.weeks.keys()].sort();
    if (ws.length < 2 || !recent.has(ws.at(-1))) continue;
    const [before, after] = [p.weeks.get(ws.at(-2)), p.weeks.get(ws.at(-1))];
    if (before === after) continue;
    changes.push({ ean: p.ean, ...name.get(p.ean), chain: p.chain, city: p.city, from_cents: before, to_cents: after, change_pct: Math.round(((after - before) / before) * 1000) / 10 });
  }
  return {
    rises: changes.filter((c) => c.change_pct > 0).sort((a, b) => b.change_pct - a.change_pct).slice(0, limit),
    drops: changes.filter((c) => c.change_pct < 0).sort((a, b) => a.change_pct - b.change_pct).slice(0, limit),
  };
}

// A chained price index by week (first week = 100): each week moves by the geometric mean of the change of every
// product-chain-city seen in both that week and the one before. Weeks with nothing to compare carry the last value.
function trend(db, { now = Date.now(), weeks = 26 } = {}) {
  const pairs = [...weeklyPairs(db, { now, weeks }).values()];
  const allWeeks = [...new Set(pairs.flatMap((p) => [...p.weeks.keys()]))].sort();
  const out = [];
  let index = 100;
  for (let i = 0; i < allWeeks.length; i++) {
    if (i > 0) {
      const logs = pairs.filter((p) => p.weeks.has(allWeeks[i]) && p.weeks.has(allWeeks[i - 1]))
        .map((p) => Math.log(p.weeks.get(allWeeks[i]) / p.weeks.get(allWeeks[i - 1])));
      if (logs.length) index *= Math.exp(logs.reduce((s, x) => s + x, 0) / logs.length);
    }
    out.push({ week: allWeeks[i], index: Math.round(index * 10) / 10 });
  }
  return out;
}

// Products several people buy that have no verified price lately: where a new price helps most.
function stale(db, { now = Date.now(), days = 14, limit = 10 } = {}) {
  return db.prepare(`
    SELECT p.ean, pr.name, pr.quantity, COUNT(DISTINCT p.user_id) AS buyers,
           MAX(CASE WHEN p.status = 'verified' THEN p.day END) AS last_verified
    FROM purchases p JOIN products pr ON pr.ean = p.ean
    WHERE p.deleted_at IS NULL GROUP BY p.ean
    HAVING buyers >= 2 AND (last_verified IS NULL OR last_verified < ?) -- one buyer would be one person's shopping
    ORDER BY buyers DESC, last_verified LIMIT ?`).all(dayAgo(now, days), limit);
}

// The basket of each city: the products most people there buy again and again (2+ times in 90 days, at that city's
// shops), with the usual verified price (median, 30 days) when there is one. A product shows only when at least
// CITY_MIN_PEOPLE people buy it that way: never one person's shopping.
const CITY_MIN_PEOPLE = 2;
function cityBaskets(db, { now = Date.now(), days = 90, limit = 20, minTimes = 2 } = {}) {
  const since = dayAgo(now, days);
  const rows = db.prepare(`
    WITH repeat AS (
      SELECT COALESCE(s.city, ?) AS city, p.ean, p.user_id FROM purchases p JOIN stores s ON s.id = p.store_id
      WHERE p.deleted_at IS NULL AND p.day > ? GROUP BY city, p.ean, p.user_id HAVING COUNT(*) >= ?)
    SELECT r.city, r.ean, pr.name, pr.quantity, COUNT(*) AS people FROM repeat r JOIN products pr ON pr.ean = r.ean
    GROUP BY r.city, r.ean HAVING people >= ? ORDER BY r.city, people DESC, pr.name`).all(DEFAULT_CITY, since, minTimes, CITY_MIN_PEOPLE);
  const verified = verifiedRows(db, { since: dayAgo(now, 30) });
  const byCity = groupBy(rows, (r) => r.city);
  return [...byCity].map(([city, items]) => {
    const top = items.slice(0, limit).map((i) => {
      const prices = verified.filter((v) => v.ean === i.ean && v.city === city).map((v) => v.price_cents);
      return { ean: i.ean, name: i.name, quantity: i.quantity, people: i.people, median_cents: prices.length ? median(prices) : null };
    });
    const priced = top.filter((i) => i.median_cents != null);
    return { city, items: top, priced: priced.length, total_cents: priced.reduce((s, i) => s + i.median_cents, 0) };
  }).sort((a, b) => (a.city === DEFAULT_CITY ? -1 : b.city === DEFAULT_CITY ? 1 : a.city.localeCompare(b.city, 'pt')));
}

module.exports = { cityBaskets, CITY_MIN_PEOPLE, productStats, storeIndex, categoryIndex, movers, trend, stale, priceIndex, STORE_MIN_PRICES, STORE_MIN_PEOPLE };
