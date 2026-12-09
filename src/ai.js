// Photo reading by an AI model (label photos and receipts). Grok (xAI) when XAI_API_KEY is set (owner, 2026-12-09),
// else Claude when ANTHROPIC_API_KEY is set, else off. Every read counts against one monthly cap in USD
// (AI_MONTHLY_CAP_USD; the older CLAUDE_/MATCHER_ names still work), kept in api_spend.
// A reader is { provider, model, price, readImage({ jpeg, instructions, schema, name, maxTokens }) }
// → { parsed (object or null), usage: { input_tokens, output_tokens }, refused }.
const { z } = require('zod');

const XAI_URL = 'https://api.x.ai/v1/responses';
const XAI_DEFAULT_MODEL = 'grok-4.7';
// Published rates, USD per million tokens (docs.grok.com/docs/models, checked 2026-12-09). An unknown model is
// counted at the dearest known rate, so the cap is never undercounted.
const XAI_PRICES = {
  'grok-4.7': { input: 2, output: 6 }, 'grok-4.6': { input: 2, output: 6 }, 'grok-4.5': { input: 2, output: 6 },
  'grok-4.3': { input: 1.25, output: 2.5 },
};
const CLAUDE_MODEL = 'claude-opus-5-5';
const CLAUDE_PRICE = { input: 4, output: 20 };

const capUsd = (env = process.env) => Number(env.AI_MONTHLY_CAP_USD || env.CLAUDE_MONTHLY_CAP_USD || env.MATCHER_MONTHLY_CAP_USD) || 0;
const provider = (env = process.env) => (env.XAI_API_KEY ? 'xai' : env.ANTHROPIC_API_KEY ? 'anthropic' : null);
// On when there is a key and a cap.
const aiOn = (env = process.env) => Boolean(provider(env)) && capUsd(env) > 0;

// zod → the JSON Schema a strict structured output accepts: no $schema, no ±2^53 integer bounds.
function jsonSchema(schema) {
  const walk = (s) => {
    if (Array.isArray(s)) return s.map(walk);
    if (!s || typeof s !== 'object') return s;
    const out = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === '$schema') continue;
      if ((k === 'minimum' || k === 'maximum') && Math.abs(v) >= Number.MAX_SAFE_INTEGER) continue;
      out[k] = walk(v);
    }
    return out;
  };
  return walk(z.toJSONSchema(schema));
}

function xaiReader({ apiKey, model = XAI_DEFAULT_MODEL, fetchImpl = fetch, timeoutMs = 90000 } = {}) {
  return {
    provider: 'xai',
    model,
    price: XAI_PRICES[model] || { input: 2, output: 6 },
    async readImage({ jpeg, instructions, schema, name = 'result', maxTokens = 4000 }) {
      const res = await fetchImpl(XAI_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          max_output_tokens: maxTokens,
          store: false,
          input: [{ role: 'user', content: [
            { type: 'input_image', image_url: `data:image/jpeg;base64,${jpeg.toString('base64')}`, detail: 'high' },
            { type: 'input_text', text: instructions },
          ] }],
          text: { format: { type: 'json_schema', name, schema: jsonSchema(schema), strict: true } },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`xai ${res.status}: ${(body.error && (body.error.message || body.error)) || body.code || 'error'}`);
      const u = body.usage || {};
      const usage = { input_tokens: u.input_tokens ?? u.prompt_tokens ?? 0, output_tokens: u.output_tokens ?? u.completion_tokens ?? 0 };
      const text = typeof body.output_text === 'string' ? body.output_text
        : (body.output || []).flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
      const refused = (body.output || []).some((o) => (o.content || []).some((c) => c.type === 'refusal'));
      let parsed = null;
      try { parsed = refused ? null : schema.parse(JSON.parse(text)); } catch { parsed = null; }
      return { parsed, usage, refused };
    },
  };
}

function claudeReader({ client } = {}) {
  return {
    provider: 'anthropic',
    model: CLAUDE_MODEL,
    price: CLAUDE_PRICE,
    async readImage({ jpeg, instructions, schema, maxTokens = 4000, effort = 'low' }) {
      if (!client) client = new (require('@anthropic-ai/sdk'))();
      const { zodOutputFormat } = require('@anthropic-ai/sdk/helpers/zod');
      const r = await client.messages.parse({
        model: CLAUDE_MODEL,
        max_tokens: maxTokens,
        output_config: { effort, format: zodOutputFormat(schema) },
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
          { type: 'text', text: instructions },
        ] }],
      });
      const u = r.usage || {};
      const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      const refused = r.stop_reason === 'refusal';
      return { parsed: refused ? null : r.parsed_output || null, usage: { input_tokens: input, output_tokens: u.output_tokens || 0 }, refused };
    },
  };
}

// The reader the environment asks for, or null while reading is off.
function photoReader(env = process.env, { fetchImpl } = {}) {
  const p = provider(env);
  if (p === 'xai') return xaiReader({ apiKey: env.XAI_API_KEY, model: env.XAI_MODEL || XAI_DEFAULT_MODEL, fetchImpl });
  if (p === 'anthropic') return claudeReader();
  return null;
}

module.exports = { photoReader, xaiReader, claudeReader, aiOn, capUsd, jsonSchema, XAI_PRICES, XAI_DEFAULT_MODEL };
