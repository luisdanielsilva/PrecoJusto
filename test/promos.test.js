// "Promoções a Decorrer": promotion announcements in a fixed forum channel, then on air for everyone (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { createLoginToken } = require('../src/auth');
const { postPromo, promoOnAir } = require('../src/promos');
const { addPost } = require('../src/routes/forum');

const MIN = 60000;
const HOUR = 60 * MIN;

async function login(ctx, email, alias) {
  const token = createLoginToken(ctx.db, email);
  const res = await fetch(`${ctx.base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${token}`, redirect: 'manual' });
  if (alias) ctx.db.prepare('UPDATE users SET last_contribution = ?, alias = ? WHERE email = ?').run(new Date().toISOString(), alias, email);
  return { headers: { cookie: res.headers.get('set-cookie').split(';')[0] } };
}

async function setup(t) {
  const ctx = await startApp(t, { publicMode: true });
  ctx.db.prepare("INSERT INTO stores (id, chain, name, lat, lon) VALUES ('c', 'Continente', 'Continente Nova Arcada', 41.5, -8.4)").run();
  ctx.db.prepare("INSERT INTO users (name, email) VALUES ('Ana', 'ana@example.com')").run();
  return ctx;
}
const promo = (product, extra = {}) => ({ product, store_id: 'c', normal_cents: 899, promo_cents: 599, ...extra });

test('on air for an hour; the next one takes over; never under a minute (a burst queues up)', async (t) => {
  const { db } = await setup(t);
  const t0 = Date.parse('2026-12-06T10:00:00Z');
  const post = (name, at) => postPromo(db, 1, promo(name), { now: at, addPost });
  assert.strictEqual(promoOnAir(db, t0).current, null);
  post('Azeite', t0);
  let now = promoOnAir(db, t0 + 30 * MIN);
  assert.strictEqual(now.current.product, 'Azeite');
  assert.strictEqual(now.next_change_at, t0 + HOUR);
  assert.strictEqual(promoOnAir(db, t0 + HOUR).current, null, 'gone after an hour');

  const t1 = t0 + 2 * HOUR;
  post('Café', t1);
  post('Leite', t1 + 10 * MIN); // ends Café's slot
  post('Arroz', t1 + 10 * MIN + 5000); // 5 s later: waits until Leite has had its minute
  assert.strictEqual(promoOnAir(db, t1 + 9 * MIN).current.product, 'Café');
  now = promoOnAir(db, t1 + 10 * MIN + 30000);
  assert.strictEqual(now.current.product, 'Leite');
  assert.strictEqual(now.queued, 1);
  assert.strictEqual(now.next_change_at, t1 + 11 * MIN);
  assert.strictEqual(promoOnAir(db, t1 + 11 * MIN).current.product, 'Arroz');
  assert.strictEqual(promoOnAir(db, t1 + 11 * MIN + HOUR - 1).current.product, 'Arroz');
  assert.strictEqual(promoOnAir(db, t1 + 11 * MIN + HOUR).current, null);
});

test('a hidden (moderated) announcement goes off air', async (t) => {
  const { db } = await setup(t);
  const t0 = Date.now();
  const { id } = postPromo(db, 1, promo('Azeite'), { now: t0, addPost });
  assert.ok(promoOnAir(db, t0 + 1000).current);
  db.prepare('UPDATE threads SET hidden = 1 WHERE id = ?').run(id);
  assert.strictEqual(promoOnAir(db, t0 + 1000).current, null);
});

test('API: contributors announce in the channel; every signed-in user sees what is on air', async (t) => {
  const ctx = await setup(t);
  const ana = await login(ctx, 'ana@example.com', 'Poupadora');
  const member = await login(ctx, 'm@example.com', null);
  const ch = await (await ctx.get('/api/forum/channels', ana)).json();
  assert.deepStrictEqual(ch.channels.map((c) => [c.id, c.name]), [['promocoes', 'Promoções a Decorrer'], ['geral', 'Geral']]);

  const bad = async (body, re) => { const r = await ctx.post('/api/forum/promos', body, ana); assert.strictEqual(r.status, 400); assert.match((await r.json()).message, re); };
  await bad({ store_id: 'c', promo_cents: 100 }, /produto/);
  await bad(promo('Azeite', { store_id: 'x' }), /loja/);
  await bad({ product: 'Azeite', store_id: 'c', normal_cents: 899 }, /preço em promoção ou o desconto/);
  await bad(promo('Azeite', { promo_cents: 999 }), /mais baixo/);
  await bad({ product: 'Azeite', store_id: 'c', discount_pct: 99 }, /entre 1 e 95/);
  assert.strictEqual((await ctx.post('/api/forum/promos', promo('Azeite'), member)).status, 403);

  const r = await ctx.post('/api/forum/promos', promo('Azeite Gallo 750 ml', { promo: 'Leve 2, pague 1' }), ana);
  assert.strictEqual(r.status, 201);
  const { id } = await r.json();
  const now = await (await ctx.get('/api/promos/now', member)).json();
  assert.strictEqual(now.current.product, 'Azeite Gallo 750 ml');
  assert.deepStrictEqual([now.current.store, now.current.normal_cents, now.current.promo_cents, now.current.discount_pct, now.current.by], ['Continente Nova Arcada', 899, 599, 33, 'Poupadora']);
  assert.doesNotMatch(JSON.stringify(now), /@example\.com/);

  const th = await (await ctx.get(`/api/forum/${id}`, ana)).json();
  assert.strictEqual(th.thread.channel_name, 'Promoções a Decorrer');
  assert.match(th.posts[0].body, /Leve 2, pague 1\nLoja: Continente Nova Arcada\nPreço normal: 8,99 €\nPreço em promoção: 5,99 €\nDesconto: 33 %/);
  assert.strictEqual(th.promo.promo_cents, 599);

  const inPromos = await ctx.post('/api/forum', { title: 'Conversa', body: 'olá', channel: 'promocoes' }, ana);
  assert.strictEqual(inPromos.status, 400, 'only announcements in the promotions channel');
  assert.strictEqual((await ctx.post('/api/forum', { title: 'Conversa', body: 'olá' }, ana)).status, 201);
  const geral = await (await ctx.get('/api/forum?channel=geral', ana)).json();
  assert.deepStrictEqual(geral.threads.map((x) => x.title), ['Conversa']);
  const promosList = await (await ctx.get('/api/forum?channel=promocoes', ana)).json();
  assert.deepStrictEqual(promosList.threads.map((x) => x.title), ['Azeite Gallo 750 ml']);
});
