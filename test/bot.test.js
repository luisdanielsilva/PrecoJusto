const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { findTopic, postWeeklyThread } = require('../src/bot');

const NOW = new Date('2026-12-04T09:00:00Z');
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const { db } = ctx;
  db.prepare("INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('l','Lidl','L','Braga',41.5,-8.4)").run();
  db.prepare("INSERT INTO products (ean, name) VALUES ('1000000000001', 'Azeite virgem extra'), ('1000000000002', 'Leite')").run();
  let n = 0;
  const v = (ean, cents, day) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, 1, ?, 'l', ?, ?, 'verified')").run(`bt-${++n}-xxxxxxxx`, ean, cents, day);
  for (const d of ['2026-10-10', '2026-10-15', '2026-10-20']) { v('1000000000001', 700, d); v('1000000000002', 100, d); }
  for (const d of ['2026-11-10', '2026-11-20', '2026-12-01']) { v('1000000000001', 784, d); v('1000000000002', 101, d); }
  return ctx;
}

test('the topic is the clearest real change (azeite +12 %, not leite +1 %)', async (t) => {
  const { db } = await setup(t);
  assert.deepStrictEqual(findTopic(db, { now: NOW }), { ean: '1000000000001', name: 'Azeite virgem extra', before_cents: 700, now_cents: 784, pct: 12, city: 'Braga' });
});

test('the weekly thread is posted and labelled as a bot, with the facts it used; nothing without data or API', async (t) => {
  const { db, get } = await setup(t);
  process.env.CLAUDE_MONTHLY_CAP_USD = '5';
  t.after(() => { delete process.env.CLAUDE_MONTHLY_CAP_USD; });
  const calls = [];
  const client = { messages: { create: async (p) => { calls.push(p); return { stop_reason: 'end_turn', usage: { input_tokens: 200, output_tokens: 80 },
    content: [{ type: 'text', text: 'O azeite subiu 12% em Braga este mês. Onde o costumam comprar?' }] }; } } };
  const r = await postWeeklyThread(db, { client, now: NOW });
  assert.strictEqual(r.posted, true);
  assert.match(calls[0].messages[0].content, /7,00 € há um mês, 7,84 € agora \(\+12%\)/);
  const list = await (await get('/api/forum', { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.deepStrictEqual(list.threads.map((x) => [x.title, x.is_bot, x.by]), [['Azeite virgem extra: +12% em Braga este mês', 1, 'Preços (bot)']]);
  const posts = await (await get(`/api/forum/${r.thread_id}`, { headers: { 'Tailscale-User-Login': 'a@x' } })).json();
  assert.strictEqual(posts.posts[0].is_bot, 1);
  assert.match(posts.posts[0].body, /escrita automaticamente pelo bot/);
  db.prepare('DELETE FROM purchases').run();
  assert.strictEqual((await postWeeklyThread(db, { client, now: NOW })).posted, false, 'no data → no thread');
});
