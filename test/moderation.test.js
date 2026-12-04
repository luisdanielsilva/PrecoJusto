const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const H = (login) => ({ headers: { 'Tailscale-User-Login': login } });
test('report → admin hides (gone for others, marked for the admin) → ban stops posting; only the admin moderates', async (t) => {
  const ctx = await startApp(t, { users: [{ name: 'Owner', login: 'o@x' }, { name: 'Ana', login: 'a@x' }, { name: 'Troll', login: 't@x' }] });
  ctx.db.prepare('UPDATE users SET is_admin = 1 WHERE id = 1').run();
  const th = (await (await ctx.post('/api/forum', { title: 'Olá a todos', body: 'Primeira mensagem' }, H('a@x'))).json()).id;
  await ctx.post(`/api/forum/${th}`, { body: 'SPAM compre já' }, H('t@x'));
  const spamId = ctx.db.prepare("SELECT id FROM posts WHERE body LIKE 'SPAM%'").pluck().get();
  assert.strictEqual((await ctx.post('/api/report', { kind: 'post', id: spamId, reason: 'publicidade' }, H('a@x'))).status, 201);
  assert.strictEqual((await ctx.get('/api/mod/reports', H('a@x'))).status, 403, 'not an admin');
  const reps = await (await ctx.get('/api/mod/reports', H('o@x'))).json();
  assert.deepStrictEqual(reps.reports.map((r) => [r.kind, r.target_id, r.reports]), [['post', spamId, 1]]);
  assert.strictEqual((await ctx.post('/api/mod/hide', { kind: 'post', id: spamId }, H('a@x'))).status, 403);
  await ctx.post('/api/mod/hide', { kind: 'post', id: spamId }, H('o@x'));
  const forAna = await (await ctx.get(`/api/forum/${th}`, H('a@x'))).json();
  assert.deepStrictEqual(forAna.posts.map((p) => p.body), ['Primeira mensagem']);
  const forOwner = await (await ctx.get(`/api/forum/${th}`, H('o@x'))).json();
  assert.deepStrictEqual(forOwner.posts.map((p) => [p.body, p.hidden]), [['Primeira mensagem', 0], ['SPAM compre já', 1]]);
  await ctx.post('/api/mod/ban', { user_id: 3 }, H('o@x'));
  const r = await ctx.post(`/api/forum/${th}`, { body: 'outra vez' }, H('t@x'));
  assert.strictEqual(r.status, 403);
  assert.strictEqual((await r.json()).error, 'banned');
  assert.strictEqual((await ctx.get(`/api/forum/${th}`, H('t@x'))).status, 200, 'can still read');
  assert.strictEqual((await ctx.post('/api/mod/ban', { user_id: 1 }, H('o@x'))).status, 400, 'the admin cannot be banned');
});
