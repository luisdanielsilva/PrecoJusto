const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startApp } = require('./helpers');
const { runTracker } = require('../src/tracker/run');
const { pendingWork } = require('../src/chain-links');

const page = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', 'pages', f), 'utf8');
const pdUrl = (pid) => `https://www.pingodoce.pt/home/produtos/x/p-${pid}.html`;
const gtm = (pid, price) => `<h1>x</h1><div data-gtm-info="{&quot;items&quot;:[{&quot;item_id&quot;:&quot;${pid}&quot;,&quot;price&quot;:${price}}]}"></div>`;

async function setup(t, n = 3) {
  const ctx = await startApp(t);
  for (let i = 1; i <= n; i++) {
    const ean = `500011263792${i}`.slice(0, 13);
    ctx.db.prepare('INSERT INTO products (ean) VALUES (?)').run(`${1000000000000 + i}`);
    ctx.db.prepare("INSERT INTO chain_links (ean, chain, status, pid, url) VALUES (?, 'Pingo Doce', 'matched', ?, ?)").run(`${1000000000000 + i}`, String(i), pdUrl(i));
    ctx.db.prepare("INSERT INTO chain_links (ean, chain, status, pid, url) VALUES (?, 'Continente', 'matched', ?, ?)").run(`${1000000000000 + i}`, `c${i}`, `https://www.continente.pt/p-${i}.html`);
  }
  ctx.pages = new Map();
  ctx.requested = [];
  ctx.fetchImpl = async (url) => { ctx.requested.push(url); const [status, body] = ctx.pages.get(url) || [404, 'not found']; return { status, ok: status < 400, text: async () => body }; };
  ctx.run = (opts = {}) => runTracker(ctx.db, { fetchImpl: ctx.fetchImpl, sleep: async () => {}, day: '2026-12-04', ...opts });
  return ctx;
}

test('every matched Pingo Doce link once, Continente never; two runs the same day keep one row each', async (t) => {
  const ctx = await setup(t);
  for (let i = 1; i <= 3; i++) ctx.pages.set(pdUrl(i), [200, gtm(i, 1 + i / 10)]);
  const c = await ctx.run();
  assert.deepStrictEqual([c.ok, c.failed, c.skipped], [3, 0, 0]);
  assert.ok(ctx.requested.every((u) => u.includes('pingodoce.pt')), 'Continente is never requested');
  await ctx.run();
  assert.strictEqual(ctx.db.prepare('SELECT COUNT(*) FROM online_prices').pluck().get(), 3);
  assert.strictEqual(ctx.db.prepare("SELECT price_cents FROM online_prices WHERE ean = '1000000000002'").pluck().get(), 120);
});

test('a block (429 / challenge) stops that chain for the day and counts no failures', async (t) => {
  const ctx = await setup(t);
  for (let i = 1; i <= 3; i++) ctx.pages.set(pdUrl(i), [429, 'Too Many Requests']);
  const c = await ctx.run({ random: () => 0 });
  assert.strictEqual(ctx.requested.length, 1, 'stops after the first block');
  assert.deepStrictEqual([c.ok, c.failed, c.skipped, c.blocked_chains], [0, 0, 3, ['Pingo Doce']]);
  assert.strictEqual(ctx.db.prepare('SELECT MAX(fail_count) FROM chain_links').pluck().get(), 0);
});

test('pauses between requests (4–12 s) and a daily cap', async (t) => {
  const ctx = await setup(t);
  for (let i = 1; i <= 3; i++) ctx.pages.set(pdUrl(i), [200, gtm(i, 1)]);
  const pauses = [];
  const c = await ctx.run({ sleep: async (ms) => { pauses.push(ms); }, cap: 2, random: () => 0.5 });
  assert.strictEqual(ctx.requested.length, 2);
  assert.strictEqual(c.skipped, 1);
  assert.deepStrictEqual(pauses, [8000]);
});

test('failure counter: fail, fail → back to the matcher; fail, success, fail → not', async (t) => {
  const ctx = await setup(t, 1);
  const url = pdUrl(1);
  const listed = () => pendingWork(ctx.db).some((w) => w.chain === 'Pingo Doce');
  ctx.pages.set(url, [200, '<html>no price</html>']);
  await ctx.run(); assert.strictEqual(listed(), false);
  await ctx.run(); assert.strictEqual(listed(), true, 'two failures in a row');
  ctx.pages.set(url, [200, gtm(1, 1)]);
  await ctx.run(); assert.strictEqual(listed(), false, 'a success resets the counter');
  ctx.pages.set(url, [500, 'oops']);
  await ctx.run(); assert.strictEqual(listed(), false);
  assert.match(ctx.db.prepare("SELECT last_error FROM chain_links WHERE chain = 'Pingo Doce'").pluck().get(), /HTTP 500/);
});

test('a page showing another product (e.g. after a redirect) is a failure, not a price', async (t) => {
  const ctx = await setup(t, 1);
  ctx.pages.set(pdUrl(1), [200, gtm(999, 1)]);
  const c = await ctx.run();
  assert.strictEqual(c.failed, 1);
  assert.strictEqual(ctx.db.prepare('SELECT COUNT(*) FROM online_prices').pluck().get(), 0);
});

test('promotions are counted from the real promotion page', async (t) => {
  const ctx = await setup(t, 1);
  ctx.db.prepare("UPDATE chain_links SET pid = '1005075' WHERE chain = 'Pingo Doce'").run();
  ctx.pages.set(pdUrl(1), [200, page('pingodoce-promo.html')]);
  const c = await ctx.run();
  assert.strictEqual(c.promos, 1);
  assert.deepStrictEqual(ctx.db.prepare('SELECT price_cents, old_price_cents, promo, promo_until FROM online_prices').get(),
    { price_cents: 229, old_price_cents: 299, promo: 1, promo_until: '2026-12-07' });
});
