const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { matchViaApi, spentThisMonth } = require('../src/matcher/api');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };
const reply = (text, usage = { input_tokens: 10000, output_tokens: 1000 }, extra = {}) => ({ content: [{ type: 'text', text }], usage, stop_reason: 'end_turn', ...extra });
const fakeClient = (r) => { const calls = []; return { calls, beta: { messages: { create: async (p) => { calls.push(p); return r; } } } }; };

async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await ctx.post('/api/scan', { code: '5000112637922' }, A);
  return ctx;
}
const good = JSON.stringify({ ean: '5000112637922', results: [
  { chain: 'Continente', status: 'not_found', reason: 'no EAN match' },
  { chain: 'Pingo Doce', status: 'matched', pid: '1', url: 'https://www.pingodoce.pt/p-1.html', name: 'Coca-Cola', size: null, ean_listed: null, price_cents: 99, reason: 'same brand' }] });

test('the request: Opus 5.5, MCP connector both halves, refusal fallbacks, effort set; the answer goes through the writer', async (t) => {
  const { db } = await setup(t);
  const client = fakeClient(reply(`Aqui está:\n${good}`));
  const r = await matchViaApi(db, '5000112637922', { client, mcpUrl: 'https://mcp.example/sse', mcpName: 'prices', capUsd: 10, now: new Date('2026-12-04') });
  const p = client.calls[0];
  assert.strictEqual(p.model, 'claude-opus-5-5');
  assert.deepStrictEqual(p.mcp_servers, [{ type: 'url', url: 'https://mcp.example/sse', name: 'prices' }]);
  assert.deepStrictEqual(p.tools, [{ type: 'mcp_toolset', mcp_server_name: 'prices' }]);
  assert.ok(p.betas.includes('mcp-client-2025-11-20') && p.betas.includes('server-side-fallback-2026-07-01'));
  assert.strictEqual(p.fallbacks, 'default');
  assert.strictEqual(p.output_config.effort, 'medium');
  assert.strictEqual(r.applied.length, 2);
  // 10 000 in × $4/M + 1 000 out × $20/M = $0.06
  assert.strictEqual(spentThisMonth(db, new Date('2026-12-04')), 60000);
});

test('the monthly cap: once reached, nothing is sent until next month', async (t) => {
  const { db } = await setup(t);
  db.prepare("INSERT INTO api_spend (month, micro_usd, calls) VALUES ('2026-12', 5000000, 80)").run();
  const client = fakeClient(reply(good));
  const r = await matchViaApi(db, '5000112637922', { client, mcpUrl: 'https://mcp.example', capUsd: 5, now: new Date('2026-12-20') });
  assert.match(r.reason, /monthly cap reached/);
  assert.strictEqual(client.calls.length, 0);
  const next = await matchViaApi(db, '5000112637922', { client, mcpUrl: 'https://mcp.example', capUsd: 5, now: new Date('2027-01-02') });
  assert.strictEqual(next.ok, true);
});

test('a refusal or a non-JSON answer changes nothing (links stay pending) but its cost is counted', async (t) => {
  const { db } = await setup(t);
  let r = await matchViaApi(db, '5000112637922', { client: fakeClient(reply('', undefined, { stop_reason: 'refusal', stop_details: { category: 'cyber' } })), mcpUrl: 'https://m', capUsd: 5 });
  assert.match(r.reason, /refused \(cyber\)/);
  r = await matchViaApi(db, '5000112637922', { client: fakeClient(reply('não encontrei nada')), mcpUrl: 'https://m', capUsd: 5 });
  assert.strictEqual(r.ok, false);
  assert.ok(db.prepare("SELECT COUNT(*) FROM chain_links WHERE status = 'pending'").pluck().get() === 2);
  assert.strictEqual(db.prepare('SELECT calls FROM api_spend').pluck().get(), 2);
});

test('not configured: says so, calls nothing', async (t) => {
  const { db } = await setup(t);
  const client = fakeClient(reply(good));
  assert.match((await matchViaApi(db, '5000112637922', { client, capUsd: 5 })).reason, /MATCHER_MCP_URL/);
  assert.match((await matchViaApi(db, '5000112637922', { client, mcpUrl: 'https://m' })).reason, /CAP/);
  assert.strictEqual(client.calls.length, 0);
});
