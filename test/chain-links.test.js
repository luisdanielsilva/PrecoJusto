const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const T = { headers: { 'X-Internal-Token': 'test-internal-token' } };

test('a new product creates exactly one pending row per tracked chain; rescans add nothing', async (t) => {
  const { db, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await post('/api/scan', { code: '5000112637922' }, A);
  await post('/api/scan', { code: '5000112637922' }, A);
  assert.deepStrictEqual(db.prepare('SELECT chain, status FROM chain_links ORDER BY chain').all(),
    [{ chain: 'Continente', status: 'pending' }, { chain: 'Pingo Doce', status: 'pending' }]);
});

test('/api/internal/pending lists pending links and matched links failing twice or more', async (t) => {
  const { db, post, get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await post('/api/scan', { code: '5000112637922' }, A);
  await post('/api/scan', { code: '96385074' }, A);
  db.prepare("UPDATE chain_links SET status = 'matched', fail_count = 1 WHERE ean = '96385074' AND chain = 'Continente'").run();
  db.prepare("UPDATE chain_links SET status = 'matched', fail_count = 2 WHERE ean = '96385074' AND chain = 'Pingo Doce'").run();
  const { pending } = await (await get('/api/internal/pending', T)).json();
  assert.deepStrictEqual(pending.map((p) => `${p.ean}/${p.chain}/${p.status}`).sort(),
    ['5000112637922/Continente/pending', '5000112637922/Pingo Doce/pending', '96385074/Pingo Doce/matched']);
});

test('internal endpoints refuse requests without the token or coming through the proxy', async (t) => {
  const { get } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  assert.strictEqual((await get('/api/internal/pending')).status, 403);
  assert.strictEqual((await get('/api/internal/pending', { headers: { 'X-Internal-Token': 'wrong' } })).status, 403);
  assert.strictEqual((await get('/api/internal/pending', { headers: { 'X-Internal-Token': 'test-internal-token', 'Tailscale-User-Login': 'a@x' } })).status, 403);
  assert.strictEqual((await get('/api/internal/pending', { headers: { 'X-Internal-Token': 'test-internal-token', 'X-Forwarded-For': '100.82.169.15' } })).status, 403);
  assert.strictEqual((await get('/api/internal/pending', T)).status, 200);
});
