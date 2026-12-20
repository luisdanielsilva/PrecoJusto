// Photo reading by an AI model (label photos and receipts), any provider by configuration (owner, 2026-12-10):
//   AI_PROVIDER   xai | anthropic | openai | gemini | openrouter | mistral | ollama | compatible
//   AI_MODEL      the model's id at that provider
//   AI_API_KEY    the key (or the provider's own variable: XAI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY, ...)
//   AI_BASE_URL   for `compatible` (any OpenAI-compatible /chat/completions server), or to move a preset
//   AI_PRICE_INPUT / AI_PRICE_OUTPUT   USD per million tokens, for a model not in PRICES below
// Without AI_PROVIDER the older set-up still works: Grok when XAI_API_KEY is set, else Claude with ANTHROPIC_API_KEY.
// Every read counts against one monthly cap in USD (AI_MONTHLY_CAP_USD; the older CLAUDE_/MATCHER_ names still
// work), kept in api_spend. A reader is { provider, model, price, readImage({ jpeg, instructions, schema, name,
// maxTokens, effort }) } → { parsed (object or null), usage: { input_tokens, output_tokens }, refused }. With no `jpeg`
// it is a text-only question (the own-brand equivalents, 2026-12-20); `readText(args)` says so.
const { z } = require('zod');

// How each provider is called: `responses` (xAI's Responses API), `anthropic` (the Anthropic SDK) or `chat`
// (OpenAI-compatible chat completions with a strict JSON schema).
const PROVIDERS = {
  xai: { api: 'responses', url: 'https://api.x.ai/v1', keyVar: 'XAI_API_KEY', model: 'grok-4.7' },
  anthropic: { api: 'anthropic', keyVar: 'ANTHROPIC_API_KEY', model: 'claude-opus-5-5' },
  openai: { api: 'chat', url: 'https://api.openai.com/v1', keyVar: 'OPENAI_API_KEY', tokensField: 'max_completion_tokens', detail: true },
  gemini: { api: 'chat', url: 'https://generativelanguage.googleapis.com/v1beta/openai', keyVar: 'GEMINI_API_KEY' },
  openrouter: { api: 'chat', url: 'https://openrouter.ai/api/v1', keyVar: 'OPENROUTER_API_KEY' },
  mistral: { api: 'chat', url: 'https://api.mistral.ai/v1', keyVar: 'MISTRAL_API_KEY' },
  ollama: { api: 'chat', url: 'http://127.0.0.1:11434/v1', noKey: true, free: true },
  compatible: { api: 'chat' },
};

// Published rates, USD per million tokens (xAI docs and Anthropic's price list, checked 2026-12-09/10).
const PRICES = {
  'grok-4.7': { input: 2, output: 6 }, 'grok-4.6': { input: 2, output: 6 }, 'grok-4.5': { input: 2, output: 6 },
  'grok-4.3': { input: 1.25, output: 2.5 },
  'claude-opus-5-5': { input: 4, output: 20 }, 'claude-sonnet-5-5': { input: 2, output: 10 }, 'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};
// A model with no known rate and no AI_PRICE_* is counted dear, so the cap is never undercounted.
const UNKNOWN_PRICE = { input: 5, output: 25 };
const XAI_DEFAULT_MODEL = PROVIDERS.xai.model;

const capUsd = (env = process.env) => Number(env.AI_MONTHLY_CAP_USD || env.CLAUDE_MONTHLY_CAP_USD || env.MATCHER_MONTHLY_CAP_USD) || 0;

// The configuration the environment asks for, or null (with `why`) when reading can't run.
function aiConfig(env = process.env) {
  let name = (env.AI_PROVIDER || '').trim().toLowerCase();
  if (!name) name = env.XAI_API_KEY ? 'xai' : env.ANTHROPIC_API_KEY ? 'anthropic' : '';
  if (!name) return { off: 'no AI_PROVIDER and no key' };
  const p = PROVIDERS[name];
  if (!p) return { off: `unknown AI_PROVIDER ${name} (one of ${Object.keys(PROVIDERS).join(', ')})` };
  const apiKey = env.AI_API_KEY || (p.keyVar && env[p.keyVar]) || '';
  const model = env.AI_MODEL || (name === 'xai' && env.XAI_MODEL) || p.model || '';
  const baseUrl = (env.AI_BASE_URL || p.url || '').replace(/\/+$/, '');
  if (!apiKey && !p.noKey && !(name === 'compatible' && baseUrl)) return { off: `${name}: no key (AI_API_KEY or ${p.keyVar})` };
  if (!model) return { off: `${name}: no AI_MODEL` };
  if (p.api !== 'anthropic' && !baseUrl) return { off: `${name}: no AI_BASE_URL` };
  const pi = env.AI_PRICE_INPUT, po = env.AI_PRICE_OUTPUT;
  const price = pi !== undefined && pi !== '' && po !== undefined && po !== '' ? { input: Number(pi), output: Number(po) }
    : PRICES[model] || (p.free ? { input: 0, output: 0 } : UNKNOWN_PRICE);
  if (!(price.input >= 0 && price.output >= 0)) return { off: 'AI_PRICE_INPUT/AI_PRICE_OUTPUT are not numbers' };
  return { provider: name, api: p.api, apiKey, model, baseUrl, price, tokensField: p.tokensField || 'max_tokens', detail: Boolean(p.detail),
    timeoutMs: Number(env.AI_TIMEOUT_MS) || 90000 };
}

// On when the configuration is complete and there is a cap.
const aiOn = (env = process.env) => !aiConfig(env).off && capUsd(env) > 0;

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

const dataUrl = (jpeg) => `data:image/jpeg;base64,${jpeg.toString('base64')}`;
const parseWith = (schema, text) => { try { return schema.parse(JSON.parse(text)); } catch { return null; } };

async function postJson(fetchImpl, url, headers, body, timeoutMs, label) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = Array.isArray(out) ? out[0]?.error : out.error; // Gemini answers errors in an array
    throw new Error(`${label} ${res.status}: ${(e && (e.message || e)) || out.message || out.code || 'error'}`);
  }
  return out;
}

const tokens = (u = {}) => ({ input_tokens: u.input_tokens ?? u.prompt_tokens ?? 0, output_tokens: u.output_tokens ?? u.completion_tokens ?? 0 });

// xAI's Responses API.
function xaiReader({ apiKey, model = XAI_DEFAULT_MODEL, baseUrl = PROVIDERS.xai.url, price, fetchImpl = fetch, timeoutMs = 90000 } = {}) {
  return {
    provider: 'xai',
    model,
    price: price || PRICES[model] || UNKNOWN_PRICE,
    async readImage({ jpeg, instructions, schema, name = 'result', maxTokens = 4000 }) {
      const body = await postJson(fetchImpl, `${baseUrl}/responses`, { authorization: `Bearer ${apiKey}` }, {
        model,
        max_output_tokens: maxTokens,
        store: false,
        input: [{ role: 'user', content: [
          ...(jpeg ? [{ type: 'input_image', image_url: dataUrl(jpeg), detail: 'high' }] : []),
          { type: 'input_text', text: instructions },
        ] }],
        text: { format: { type: 'json_schema', name, schema: jsonSchema(schema), strict: true } },
      }, timeoutMs, 'xai');
      const text = typeof body.output_text === 'string' ? body.output_text
        : (body.output || []).flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
      const refused = (body.output || []).some((o) => (o.content || []).some((c) => c.type === 'refusal'));
      return { parsed: refused ? null : parseWith(schema, text), usage: tokens(body.usage), refused };
    },
  };
}

// Any OpenAI-compatible chat completions server (OpenAI, Gemini, OpenRouter, Mistral, Ollama, ...).
function chatReader({ provider = 'compatible', apiKey, model, baseUrl, price, tokensField = 'max_tokens', detail = false, fetchImpl = fetch, timeoutMs = 90000 } = {}) {
  return {
    provider,
    model,
    price: price || PRICES[model] || UNKNOWN_PRICE,
    async readImage({ jpeg, instructions, schema, name = 'result', maxTokens = 4000 }) {
      const body = await postJson(fetchImpl, `${baseUrl}/chat/completions`, apiKey ? { authorization: `Bearer ${apiKey}` } : {}, {
        model,
        [tokensField]: maxTokens,
        messages: [{ role: 'user', content: [
          ...(jpeg ? [{ type: 'image_url', image_url: detail ? { url: dataUrl(jpeg), detail: 'high' } : { url: dataUrl(jpeg) } }] : []),
          { type: 'text', text: instructions },
        ] }],
        response_format: { type: 'json_schema', json_schema: { name, schema: jsonSchema(schema), strict: true } },
      }, timeoutMs, provider);
      const msg = (body.choices && body.choices[0] && body.choices[0].message) || {};
      const refused = Boolean(msg.refusal);
      const text = typeof msg.content === 'string' ? msg.content
        : (msg.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
      return { parsed: refused ? null : parseWith(schema, text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')), usage: tokens(body.usage), refused };
    },
  };
}

// Claude, through the Anthropic SDK.
function claudeReader({ client, apiKey, model = PROVIDERS.anthropic.model, price } = {}) {
  return {
    provider: 'anthropic',
    model,
    price: price || PRICES[model] || UNKNOWN_PRICE,
    async readImage({ jpeg, instructions, schema, maxTokens = 4000, effort = 'low' }) {
      if (!client) client = new (require('@anthropic-ai/sdk'))(apiKey ? { apiKey } : {});
      const { zodOutputFormat } = require('@anthropic-ai/sdk/helpers/zod');
      const r = await client.messages.parse({
        model,
        max_tokens: maxTokens,
        output_config: { effort, format: zodOutputFormat(schema) },
        messages: [{ role: 'user', content: [
          ...(jpeg ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }] : []),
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
  const c = aiConfig(env);
  if (c.off) return null;
  const common = { apiKey: c.apiKey, model: c.model, price: c.price, timeoutMs: c.timeoutMs, ...(fetchImpl ? { fetchImpl } : {}) };
  const reader = c.api === 'responses' ? xaiReader({ ...common, baseUrl: c.baseUrl })
    : c.api === 'anthropic' ? claudeReader(common)
      : chatReader({ ...common, provider: c.provider, baseUrl: c.baseUrl, tokensField: c.tokensField, detail: c.detail });
  return withText(reader);
}

// A text-only question to the same reader.
const withText = (reader) => Object.assign(reader, { readText: (args) => reader.readImage({ ...args, jpeg: null }) });

module.exports = { photoReader, withText, aiConfig, xaiReader, chatReader, claudeReader, aiOn, capUsd, jsonSchema, PROVIDERS, PRICES, XAI_DEFAULT_MODEL, UNKNOWN_PRICE };
