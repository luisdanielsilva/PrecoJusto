// Contribuidor de topo (top 10 % by verified points in 90 days) and the full price statistics.
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken } = require('../src/auth');
const { topStanding, accessLevel } = require('../src/access');
const stats = require('../src/stats');

async function login(ctx, email) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}

const day = (ago) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);

// Users 101..120 with points; purchases to hang the points on.
let seeded = 0;
function seedPoints(db, ptsByUser, { ago = 5 } = {}) {
  db.prepare("INSERT OR IGNORE INTO stores (id, chain, name, lat, lon) VALUES ('s0', 'Lidl', 'Lidl', 41.5, -8.4)").run();
  db.prepare("INSERT OR IGNORE INTO products (ean) VALUES ('1000000000009')").run();
  for (const [id, pts] of Object.entries(ptsByUser)) {
    db.prepare("INSERT OR IGNORE INTO users (id, name) VALUES (?, 'x')").run(Number(id));
    const pid = db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, '1000000000009', 's0', 100, ?, 'verified')")
      .run(`pt-${id}-${++seeded}-xxxxxxxx`, Number(id), day(ago)).lastInsertRowid;
    db.prepare("INSERT INTO points (user_id, purchase_id, reason, points, created_at) VALUES (?, ?, 'test', ?, ?)")
      .run(Number(id), pid, pts, new Date(Date.now() - ago * 86400000).toISOString());
  }
}

test('top 10 % by verified points in 90 days, at least one place, ties in, at least 10 points', async (t) => {
  const { db } = await startApp(t);
  const pts = {};
  for (let i = 1; i <= 20; i++) pts[100 + i] = i * 10; // 10..200 points: 2 places for 20 people
  seedPoints(db, pts);
  assert.deepStrictEqual(['top', 'cutoff', 'rank', 'of'].map((k) => topStanding(db, 120)[k]), [true, 190, 1, 20]);
  assert.strictEqual(topStanding(db, 119).top, true);
  assert.strictEqual(topStanding(db, 118).top, false);
  seedPoints(db, { 118: 10 });                                  // 180 + 10 = 190: a tie at the cutoff is in
  assert.strictEqual(topStanding(db, 118).top, true);
  db.prepare('UPDATE users SET is_admin = 1 WHERE id = 120').run(); // admins don't take a place
  assert.strictEqual(topStanding(db, 117).top, false);
  assert.strictEqual(topStanding(db, 119).cutoff, 190);
});

test('points older than 90 days do not count; alone with a few points is not "top"', async (t) => {
  const { db } = await startApp(t);
  seedPoints(db, { 101: 500 }, { ago: 100 });
  assert.strictEqual(topStanding(db, 101).points, 0);
  seedPoints(db, { 102: 4 });
  assert.deepStrictEqual([topStanding(db, 102).top, topStanding(db, 102).cutoff], [false, 10]);
  seedPoints(db, { 102: 6 });
  assert.strictEqual(topStanding(db, 102).top, true);
});

test('levels: admin, a granted or ranked top contributor, and only they reach the statistics', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const { db } = ctx;
  const ana = await login(ctx, 'ana@example.com');
  const { id } = await (await ctx.get('/api/me', ana)).json();
  const overview = () => ctx.get('/api/stats/overview', ana);
  assert.strictEqual((await overview()).status, 403);
  const me = await (await ctx.get('/api/stats/me', ana)).json();
  assert.deepStrictEqual([me.level, me.stats, me.points, me.cutoff, me.share], ['member', false, 0, 10, 0.1]);
  db.prepare('UPDATE users SET top_grant = 1 WHERE id = ?').run(id);
  assert.strictEqual(accessLevel(db, { id, via: 'session' }), 'top');
  assert.strictEqual((await overview()).status, 200);
  const c = await (await ctx.get('/api/product/1000000000009/community', ana)).json();
  assert.strictEqual(c.teaser, undefined, 'top contributors also see community prices');
  db.prepare('UPDATE users SET top_grant = 0 WHERE id = ?').run(id);
  seedPoints(db, { [id]: 12 });
  assert.strictEqual(accessLevel(db, { id, via: 'session' }), 'top', 'ranked in by points');
  assert.strictEqual((await ctx.get('/api/stats/product/1000000000009', ana)).status, 200);
});

// A small market: 3 stores (2 Lidl, 1 Pingo Doce), 3 people, 3 products.
function market(db) {
  db.prepare(`INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('l1', 'Lidl', 'Lidl A', 'Braga', 41.5, -8.4),
    ('l2', 'Lidl', 'Lidl B', 'Guimarães', 41.4, -8.3), ('p1', 'Pingo Doce', 'PD A', NULL, 41.5, -8.4)`).run();
  for (const [ean, cat] of [['2000000000001', 'Leites'], ['2000000000002', 'Leites'], ['2000000000003', 'Cafés']]) db.prepare('INSERT INTO products (ean, name, category_group) VALUES (?, ?, ?)').run(ean, `P${ean.slice(-1)}`, cat);
  for (const id of [201, 202, 203]) db.prepare("INSERT INTO users (id, name) VALUES (?, 'x')").run(id);
  let n = 0;
  const buy = (u, ean, store, cents, ago) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, ?, ?, ?, ?, 'verified')").run(`mk-${++n}-xxxxxxxx`, u, ean, store, cents, day(ago));
  // Lidl A: cheap, 3 people. PD A: dearer, 2 people. Lidl B: one person only (below the threshold).
  for (const [u, ago] of [[201, 1], [202, 2], [203, 3]]) { buy(u, '2000000000001', 'l1', 100, ago); buy(u, '2000000000002', 'l1', 200, ago); buy(u, '2000000000003', 'l1', 400, ago); }
  for (const [u, ago] of [[201, 1], [202, 2]]) { buy(u, '2000000000001', 'p1', 120, ago); buy(u, '2000000000002', 'p1', 220, ago); buy(u, '2000000000003', 'p1', 440, ago); }
  buy(203, '2000000000001', 'l2', 90, 1); buy(203, '2000000000001', 'l2', 90, 2); buy(203, '2000000000001', 'l2', 90, 3);
  return { buy };
}

test('product statistics: spread, per chain and city, per store only with 3 prices from 2 people', async (t) => {
  const { db } = await startApp(t);
  market(db);
  const s = stats.productStats(db, '2000000000001');
  assert.deepStrictEqual(s.overall, { n: 8, people: 3, min_cents: 90, median_cents: 100, max_cents: 120 });
  assert.deepStrictEqual(s.chains.map((c) => [c.chain, c.city, c.n, c.median_cents]), [['Lidl', 'Guimarães', 3, 90], ['Lidl', 'Braga', 3, 100], ['Pingo Doce', 'Braga', 2, 120]]);
  assert.deepStrictEqual(s.stores.map((x) => [x.store, x.n, x.people]), [['Lidl A', 3, 3]], 'PD A has 2 prices, Lidl B one person');
  assert.strictEqual(s.stores_hidden, 2);
  assert.strictEqual(stats.productStats(db, '9999999999999').overall, null);
});

test('store index: 100 = the usual price; stores below the privacy threshold are left out', async (t) => {
  const { db } = await startApp(t);
  market(db);
  const idx = stats.storeIndex(db);
  assert.deepStrictEqual(idx.map((x) => x.store), ['Lidl A', 'PD A']);
  assert.deepStrictEqual(idx.map((x) => x.index), [100, 113.2], 'Lidl A is the usual price; PD A 13 % dearer');
  assert.deepStrictEqual(stats.storeIndex(db, { eans: new Set(['2000000000003']) }), [], 'one product is not enough to compare');
  const cats = stats.categoryIndex(db);
  assert.deepStrictEqual(cats.map((c) => [c.category, c.chains.map((x) => x.chain)]), [['Leites', ['Lidl', 'Pingo Doce']]], 'Cafés: Pingo Doce has only 2 prices there, so no comparison');
});

test('movers and the chained trend; stale needs 2 buyers', async (t) => {
  const { db } = await startApp(t);
  const { buy } = market(db);
  buy(201, '2000000000003', 'p1', 480, 9); buy(202, '2000000000003', 'p1', 480, 10); // PD coffee was 4,80 a week earlier, now 4,40
  buy(201, '2000000000002', 'l1', 180, 9);                                              // Lidl P2 was 1,80, now 2,00
  const m = stats.movers(db);
  assert.ok(m.drops.some((x) => x.ean === '2000000000003' && x.chain === 'Pingo Doce' && x.from_cents === 480 && x.to_cents === 440), JSON.stringify(m));
  assert.ok(m.rises.some((x) => x.ean === '2000000000002' && x.chain === 'Lidl' && x.change_pct === 11.1), JSON.stringify(m));
  const tr = stats.trend(db);
  assert.strictEqual(tr[0].index, 100);
  assert.ok(tr.length >= 2);
  db.prepare("INSERT INTO products (ean, name) VALUES ('3000000000001', 'Raro')").run();
  db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES ('st-1-xxxxxxxx', 201, '3000000000001', 'l1', 100, ?)").run(day(1));
  assert.deepStrictEqual(stats.stale(db), [], 'one buyer only: not listed');
  db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES ('st-2-xxxxxxxx', 202, '3000000000001', 'l1', 100, ?)").run(day(1));
  assert.deepStrictEqual(stats.stale(db).map((x) => [x.name, x.buyers, x.last_verified]), [['Raro', 2, null]]);
});

test('my points: totals, where they came from, latest, waiting for confirmation, and the rules as awarded', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const { db } = ctx;
  const ana = await login(ctx, 'pontos@example.com');
  const { id } = await (await ctx.get('/api/me', ana)).json();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('ps', 'Lidl', 'Lidl Infias', 41.5, -8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('4000000000001', 'Leite')").run();
  const add = (status, ago) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, '4000000000001', 'ps', 99, ?, ?)")
    .run(`mp-${status}-${ago}-xxxxxxxx`, id, day(ago), status).lastInsertRowid;
  const v = add('verified', 2);
  db.prepare("INSERT INTO points (user_id, purchase_id, reason, points) VALUES (?, ?, 'verified_typed', 1), (?, ?, 'first_of_week', 3)").run(id, v, id, v);
  add('pending', 1); add('pending', 30); // the old one can no longer be confirmed
  const p = await (await ctx.get('/api/points', ana)).json();
  assert.deepStrictEqual([p.total, p.this_month >= 0, p.last_90_days, p.pending, p.pending_days], [4, true, 4, 1, 7]);
  assert.deepStrictEqual(p.by_reason.map((x) => [x.reason, x.points]), [['first_of_week', 3], ['verified_typed', 1]]);
  assert.deepStrictEqual(p.recent.map((x) => [x.name, x.store, x.points, x.reasons.sort()]), [['Leite', 'Lidl Infias', 4, ['first_of_week', 'verified_typed']]]);
  const { BASE, FIRST_OF_WEEK } = require('../src/points');
  const { MISSION_POINTS } = require('../src/missions');
  assert.deepStrictEqual(p.rules, { typed: BASE.typed, label_photo: BASE.label_photo, receipt: BASE.receipt, first_of_week: FIRST_OF_WEEK, mission: MISSION_POINTS });
  assert.strictEqual(p.standing.points, 4);
  assert.strictEqual(p.level, 'member');
});
