const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken } = require('../src/auth');

test('public mode: logged-in strangers get no online prices (#67); the household still does', async (t) => {
  const ctx = await startApp(t, { publicMode: true });
  ctx.db.prepare("INSERT INTO products (ean, name) VALUES ('5000112637922', 'Leite')").run();
  ctx.db.prepare("INSERT INTO chain_links (ean, chain, status, pid, url) VALUES ('5000112637922', 'Pingo Doce', 'matched', '1', 'https://www.pingodoce.pt/p-1.html')").run();
  ctx.db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('5000112637922', 'Pingo Doce', date('now'), 99, 't')").run();
  const token = createLoginToken(ctx.db, 'x@example.com');
  const cookie = (await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  const text = await (await ctx.get('/api/product/5000112637922', { headers: { cookie } })).text();
  assert.doesNotMatch(text, /"price_cents":99|pingodoce\.pt/);
  assert.match(text, /"online_hidden":true/);
  const household = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  household.db.prepare("INSERT INTO products (ean) VALUES ('5000112637922')").run();
  household.db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES ('5000112637922', 'Pingo Doce', date('now'), 99, 't')").run();
  assert.strictEqual((await (await household.get('/api/product/5000112637922', { headers: { 'Tailscale-User-Login': 'a@x' } })).json()).online.length, 1);
});
