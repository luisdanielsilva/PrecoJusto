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
  // Days are counted back from the latest Thursday, so 1–3 days ago share an ISO week and 9–10 fall in the one before
  // (counted from today, a Monday to Wednesday run split them across weeks and the movers test failed).
  const shift = (new Date().getUTCDay() + 3) % 7; // days since Thursday
  const buy = (u, ean, store, cents, ago) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, ?, ?, ?, ?, 'verified')").run(`mk-${++n}-xxxxxxxx`, u, ean, store, cents, day(ago + shift));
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
  // confirmed 4; participation: the two recent prices (+1 each), not the one dated 30 days back
  assert.deepStrictEqual([p.total, p.confirmed_total, p.saved_total, p.last_90_days, p.pending, p.pending_days], [6, 4, 2, 4, 1, 7]);
  assert.deepStrictEqual(p.by_reason.map((x) => [x.reason, x.points]), [['first_of_week', 3], ['saved', 2], ['verified_typed', 1]]);
  assert.deepStrictEqual(p.recent.map((x) => [x.name, x.store, x.points, x.reasons.sort()]), [['Leite', 'Lidl Infias', 4, ['first_of_week', 'verified_typed']]]);
  const { BASE, FIRST_OF_WEEK } = require('../src/points');
  const { MISSION_POINTS } = require('../src/missions');
  assert.deepStrictEqual(p.rules, { saved: 1, saved_daily_cap: 10, typed: BASE.typed, label_photo: BASE.label_photo, receipt: BASE.receipt, first_of_week: FIRST_OF_WEEK, mission: MISSION_POINTS, store_request: 5 });
  assert.strictEqual(p.standing.points, 4, 'Contribuidor de topo counts confirmed points only');
  assert.strictEqual(p.level, 'member');
});

test('participation: +1 for each price saved, at once; once per product, store and day; recent dates; 10 a day; gone if deleted or flagged', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  const { db } = ctx;
  const { savedPoints } = require('../src/points');
  const me = await login(ctx, 'esforco@example.com');
  const { id } = await (await ctx.get('/api/me', me)).json();
  db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('e1', 'Lidl', 'Lidl', 41.5, -8.4), ('e2', 'Aldi', 'Aldi', 41.5, -8.4)").run();
  for (let i = 0; i < 14; i++) db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(`50000000000${String(i).padStart(2, '0')}`, `P${i}`);
  let n = 0;
  const save = async (ean, store = 'e1', d = day(0), cents = 100) => (await ctx.post('/api/purchase', { client_id: `ef-${++n}-xxxxxxxxxx`, ean, store_id: store, price_cents: cents, day: d }, me)).json();

  assert.strictEqual((await save('5000000000000')).points, 1, 'saving earns +1 at once');
  assert.strictEqual((await save('5000000000000')).points, 0, 'same product, store and day: once');
  assert.strictEqual((await save('5000000000000', 'e2')).points, 1, 'another store counts');
  assert.strictEqual((await save('5000000000001', 'e1', day(20))).points, 0, 'a price from 20 days ago earns nothing');
  for (let i = 2; i < 14; i++) await save(`50000000000${String(i).padStart(2, '0')}`);
  assert.strictEqual(savedPoints(db, id), 10, 'at most 10 a day');

  const first = db.prepare('SELECT id FROM purchases WHERE user_id = ? ORDER BY id LIMIT 1').pluck().get(id);
  await ctx.call('DELETE', `/api/purchase/${first}`, me);
  db.prepare("UPDATE purchases SET status = 'flagged' WHERE user_id = ? AND store_id = 'e2'").run(id);
  assert.strictEqual(savedPoints(db, id), 10, 'deleted and flagged lose their point; the next ones under the cap take their place');
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM points WHERE user_id = ?').pluck().get(id), 0, 'nothing written to the ledger');
  const { topStanding } = require('../src/access');
  assert.strictEqual(topStanding(db, id).points, 0, 'Contribuidor de topo ignores participation points');
  const { ranking } = require('../src/top-contributor');
  assert.deepStrictEqual(ranking(db, new Date().toISOString().slice(0, 7)), [], 'so does the prize of the month');
});

test('city basket: what most people buy again and again in each city; one person alone never shows', async (t) => {
  const { startApp } = require('./helpers');
  const { cityBaskets } = require('../src/stats');
  const { db } = await startApp(t);
  db.prepare("INSERT INTO users (id, name) VALUES (91, 'a'), (92, 'b'), (93, 'c')").run();
  db.prepare("INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('cb', 'Lidl', 'Lidl', 'Braga', 41.5, -8.4), ('cg', 'Lidl', 'Lidl G', 'Guimarães', 41.4, -8.3)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('7000000000001', 'Leite'), ('7000000000002', 'Pão'), ('7000000000003', 'Café')").run();
  let n = 0;
  const buy = (u, ean, store, cents = 100, status = 'pending', day = new Date().toISOString().slice(0, 10)) =>
    db.prepare('INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, ?, ?, ?, ?, ?, ?)').run(`cb-${++n}-xxxxxxxx`, u, ean, store, cents, day, status);
  for (const u of [91, 92, 93]) { buy(u, '7000000000001', 'cb', 95, 'verified'); buy(u, '7000000000001', 'cb', 99, 'verified'); }   // Leite: 3 people
  for (const u of [91, 92]) { buy(u, '7000000000002', 'cb'); buy(u, '7000000000002', 'cb'); }                                     // Pão: 2 people
  buy(91, '7000000000003', 'cb'); buy(91, '7000000000003', 'cb');                                                                    // Café: one person only
  buy(92, '7000000000003', 'cb');                                                                                                     // ... and someone once
  for (const u of [91, 92]) { buy(u, '7000000000003', 'cg'); buy(u, '7000000000003', 'cg'); }                                     // Café in Guimarães
  const r = cityBaskets(db);
  assert.deepStrictEqual(r.map((c) => [c.city, c.items.map((i) => [i.name, i.people])]), [
    ['Braga', [['Leite', 3], ['Pão', 2]]],
    ['Guimarães', [['Café', 2]]],
  ]);
  assert.strictEqual(r[0].items[0].median_cents, 97);
  assert.strictEqual(r[0].items[1].median_cents, null, 'no verified price');
  assert.strictEqual(r[0].total_cents, 97);
});
