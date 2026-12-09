// Matcher on the Claude API (Part 2): the same prompt and the same checking writer as the CLI matcher,
// with the price MCP through the API's MCP connector, and a monthly spending cap.
const { buildPrompt } = require('./prompt');
const { applyMatcherOutput } = require('./write');

const MODEL = 'claude-opus-5-5';
// Published rates for claude-opus-5-5, USD per million tokens.
const PRICE = { input: 4, output: 20 };
const month = (d = new Date()) => d.toISOString().slice(0, 7);

function spentThisMonth(db, now = new Date()) {
  return db.prepare('SELECT micro_usd FROM api_spend WHERE month = ?').pluck().get(month(now)) || 0;
}

function recordSpend(db, usage, now = new Date(), price = PRICE) {
  const input = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
  const output = usage.output_tokens || 0;
  const micro = Math.round(input * price.input + output * price.output); // tokens × $/M = micro-dollars
  db.prepare(`INSERT INTO api_spend (month, micro_usd, calls, input_tokens, output_tokens) VALUES (?, ?, 1, ?, ?)
    ON CONFLICT (month) DO UPDATE SET micro_usd = micro_usd + excluded.micro_usd, calls = calls + 1,
      input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens`)
    .run(month(now), micro, input, output);
  return micro;
}

// → { ok, reason?, applied?, rejected?, micro_usd? }
async function matchViaApi(db, ean, { client, mcpUrl, mcpName = 'prices', capUsd, now = new Date() } = {}) {
  if (!mcpUrl) return { ok: false, reason: 'MATCHER_MCP_URL not set (#23)' };
  const capMicro = Math.round(Number(capUsd) * 1e6);
  if (!(capMicro > 0)) return { ok: false, reason: 'MATCHER_MONTHLY_CAP_USD not set' };
  if (spentThisMonth(db, now) >= capMicro) return { ok: false, reason: 'monthly cap reached; new products wait until next month' };

  const product = db.prepare('SELECT * FROM products WHERE ean = ?').get(ean);
  if (!product) return { ok: false, reason: 'unknown product' };
  const chains = db.prepare("SELECT chain FROM chain_links WHERE ean = ? AND (status = 'pending' OR (status = 'matched' AND fail_count >= 2)) ORDER BY chain").pluck().all(ean);
  if (!chains.length) return { ok: false, reason: 'nothing to match' };

  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['mcp-client-2025-11-20', 'server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium' },
    mcp_servers: [{ type: 'url', url: mcpUrl, name: mcpName }],
    tools: [{ type: 'mcp_toolset', mcp_server_name: mcpName }],
    messages: [{ role: 'user', content: buildPrompt(product, chains) }],
  });
  const micro = recordSpend(db, response.usage || {}, now);
  if (response.stop_reason === 'refusal') return { ok: false, reason: `refused (${response.stop_details?.category || 'no category'})`, micro_usd: micro };
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const m = /\{[\s\S]*\}/.exec(text);
  let out = null;
  try { out = m ? JSON.parse(m[0]) : null; } catch { out = null; }
  const result = applyMatcherOutput(db, out || { ean, results: [] });
  return { ok: result.applied.length > 0, ...result, micro_usd: micro };
}

module.exports = { matchViaApi, spentThisMonth, recordSpend, MODEL, PRICE };
