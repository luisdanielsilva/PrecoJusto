// "Pedido na loja" (owner, 2026-12-07, #234). When someone saves a price while inside a store (in_store, today), we ask
// them to update a few products there: products of that city's basket (the ones most people buy again and again,
// src/stats.js cityBaskets; see pool() for the stand-in while there is none) whose latest price at THIS store is older than STALE_DAYS, oldest first. If they save
// those prices before leaving the store (OPEN_MS after the ask, at the same store, in_store), each earns
// POINTS. Like participation points these are worked out from the prices (deleting or a flagged price takes them away)
// and never written to the verified-only ledger, so they don't count for Contribuidor de topo or the monthly prize.
const { cityBaskets } = require('./stats');
const { DEFAULT_CITY } = require('./aggregates');
const { usualBasket } = require('./basket');
const { todayLisbon } = require('../public/js/format.mjs');

const STALE_DAYS = 7;
const MAX_ITEMS = 3;
const POINTS = 5;
const OPEN_MS = 2 * 60 * 60 * 1000;
const MAX_PER_DAY = 2; // asks a day per person, whatever the store

const dayBefore = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

// Which products to look at: the city's basket; while the city has none yet (few users), the person's own basket
// (bought 2+ times), and failing that what they've bought at all (owner, 2026-12-07, so it can be tried now).
function pool(db, storeId, userId, { now, today }) {
  const city = db.prepare('SELECT COALESCE(city, ?) FROM stores WHERE id = ?').pluck().get(DEFAULT_CITY, storeId);
  const basket = cityBaskets(db, { now }).find((b) => b.city === city);
  if (basket && basket.items.length) return basket.items;
  if (!userId) return [];
  const own = usualBasket(db, userId, { today });
  return own.length ? own : usualBasket(db, userId, { today, minTimes: 1 });
}

// The products worth asking for at this store. → [{ean, last_day}]
function candidates(db, storeId, { now = Date.now(), today = todayLisbon(), exclude = new Set(), userId = null } = {}) {
  const items = pool(db, storeId, userId, { now, today });
  if (!items.length) return [];
  const last = db.prepare(`SELECT MAX(day) FROM purchases WHERE ean = ? AND store_id = ? AND deleted_at IS NULL AND status != 'flagged'`).pluck();
  const cutoff = dayBefore(today, STALE_DAYS);
  return items
    .filter((i) => !exclude.has(i.ean))
    .map((i) => ({ ean: i.ean, last_day: last.get(i.ean, storeId) }))
    .filter((i) => i.last_day && i.last_day < cutoff)
    .sort((a, b) => a.last_day.localeCompare(b.last_day))
    .slice(0, MAX_ITEMS);
}

// Called for every saved price. → { points, request } : points earned by this price, and a new ask (or null).
function onPrice(db, purchaseId, { now = Date.now(), today = todayLisbon() } = {}) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
  const out = { points: 0, request: null };
  if (!p || !p.in_store || p.day !== today || p.deleted_at) return out;
  // 1. It answers an open ask.
  if (p.status !== 'flagged') {
    const item = db.prepare(`SELECT i.request_id FROM store_request_items i JOIN store_requests r ON r.id = i.request_id
      WHERE r.user_id = ? AND r.store_id = ? AND r.expires_at > ? AND i.ean = ? AND i.done_purchase_id IS NULL`).get(p.user_id, p.store_id, now, p.ean);
    if (item) {
      db.prepare('UPDATE store_request_items SET done_purchase_id = ? WHERE request_id = ? AND ean = ?').run(p.id, item.request_id, p.ean);
      out.points = POINTS;
    }
  }
  // A price inside another store means they left: an ask from the store before closes.
  db.prepare('UPDATE store_requests SET expires_at = ? WHERE user_id = ? AND store_id != ? AND expires_at > ?').run(now, p.user_id, p.store_id, now);
  // 2. The first price of the day at this store brings an ask (if there's anything worth asking).
  const asked = db.prepare('SELECT store_id FROM store_requests WHERE user_id = ? AND day = ?').pluck().all(p.user_id, today);
  if (asked.includes(p.store_id) || asked.length >= MAX_PER_DAY) return out;
  const pricedToday = db.prepare('SELECT ean FROM purchases WHERE user_id = ? AND store_id = ? AND day = ? AND deleted_at IS NULL').pluck().all(p.user_id, p.store_id, today);
  const items = candidates(db, p.store_id, { now, today, exclude: new Set(pricedToday), userId: p.user_id });
  if (!items.length) return out;
  db.transaction(() => {
    const { lastInsertRowid: id } = db.prepare('INSERT INTO store_requests (user_id, store_id, day, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(p.user_id, p.store_id, today, now, now + OPEN_MS);
    const add = db.prepare('INSERT INTO store_request_items (request_id, ean, last_day) VALUES (?, ?, ?)');
    for (const i of items) add.run(id, i.ean, i.last_day);
    out.request = openRequest(db, p.user_id, { now });
  })();
  return out;
}

// The person's ask still open, with its products. → null | {id, store_id, store, expires_at, points_each, items: [...]}
function openRequest(db, userId, { now = Date.now() } = {}) {
  const r = db.prepare(`SELECT r.id, r.store_id, s.name AS store, r.expires_at FROM store_requests r JOIN stores s ON s.id = r.store_id
    WHERE r.user_id = ? AND r.expires_at > ? ORDER BY r.created_at DESC LIMIT 1`).get(userId, now);
  if (!r) return null;
  const items = db.prepare(`SELECT i.ean, pr.name, pr.quantity, pr.brand, i.last_day,
      (i.done_purchase_id IS NOT NULL AND pu.deleted_at IS NULL AND pu.status != 'flagged') AS done
    FROM store_request_items i JOIN products pr ON pr.ean = i.ean LEFT JOIN purchases pu ON pu.id = i.done_purchase_id
    WHERE i.request_id = ? ORDER BY i.last_day, i.rowid`).all(r.id).map((i) => ({ ...i, done: Boolean(i.done) }));
  return { ...r, points_each: POINTS, items };
}

// Points from asks answered (a deleted or flagged price earns nothing). `since` is an ISO date or time.
function requestPoints(db, userId, { since = '2000-01-01' } = {}) {
  const n = db.prepare(`SELECT COUNT(*) FROM store_request_items i JOIN store_requests r ON r.id = i.request_id
    JOIN purchases pu ON pu.id = i.done_purchase_id
    WHERE r.user_id = ? AND pu.deleted_at IS NULL AND pu.status != 'flagged' AND pu.created_at >= ?`).pluck().get(userId, since);
  return n * POINTS;
}

module.exports = { onPrice, openRequest, candidates, requestPoints, STALE_DAYS, MAX_ITEMS, POINTS, OPEN_MS, MAX_PER_DAY };
