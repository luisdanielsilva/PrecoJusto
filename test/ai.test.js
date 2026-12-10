// Photo reading by AI: any provider by configuration (owner, 2026-12-10); without AI_PROVIDER, Grok when XAI_API_KEY is
// set, else Claude, else off (2026-12-09). No network here.
const { test } = require('node:test');
const assert = require('node:assert');
const { z } = require('zod');
const { photoReader, aiConfig, xaiReader, chatReader, aiOn, capUsd, jsonSchema } = require('../src/ai');

const Schema = z.object({ readable: z.boolean(), price_cents: z.number().int().nullable(), category: z.enum(['Leite', 'Café']).nullable() });
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function fakeFetch(status, body) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { ok: status < 400, status, json: async () => body }; };
  fn.calls = calls;
  return fn;
}

test('which reader: Grok first, then Claude, else off; one cap with the older names as fallback', () => {
  assert.strictEqual(photoReader({}), null);
  assert.strictEqual(photoReader({ ANTHROPIC_API_KEY: 'a' }).provider, 'anthropic');
  const g = photoReader({ ANTHROPIC_API_KEY: 'a', XAI_API_KEY: 'x' });
  assert.deepStrictEqual([g.provider, g.model, g.price], ['xai', 'grok-4.7', { input: 2, output: 6 }]);
  assert.strictEqual(photoReader({ XAI_API_KEY: 'x', XAI_MODEL: 'grok-4.3' }).price.input, 1.25);
  assert.deepStrictEqual(photoReader({ XAI_API_KEY: 'x', XAI_MODEL: 'grok-9' }).price, { input: 5, output: 25 }, 'unknown model: counted dear');
  assert.strictEqual(capUsd({ AI_MONTHLY_CAP_USD: '2', CLAUDE_MONTHLY_CAP_USD: '5' }), 2);
  assert.strictEqual(capUsd({ CLAUDE_MONTHLY_CAP_USD: '5' }), 5);
  assert.strictEqual(aiOn({ XAI_API_KEY: 'x' }), false, 'no cap: off');
  assert.strictEqual(aiOn({ XAI_API_KEY: 'x', AI_MONTHLY_CAP_USD: '2' }), true);
});

test('Grok request: the photo as a data URL, the instructions, a strict JSON schema; answer parsed and checked', async () => {
  const f = fakeFetch(200, { output: [{ type: 'message', content: [{ type: 'output_text', text: '{"readable":true,"price_cents":129,"category":"Leite"}' }] }], usage: { input_tokens: 1200, output_tokens: 40 } });
  const r = await xaiReader({ apiKey: 'KEY', fetchImpl: f }).readImage({ jpeg: JPEG, instructions: 'Read it.', schema: Schema, name: 'label' });
  assert.deepStrictEqual(r, { parsed: { readable: true, price_cents: 129, category: 'Leite' }, usage: { input_tokens: 1200, output_tokens: 40 }, refused: false });
  const { url, init, body } = f.calls[0];
  assert.strictEqual(url, 'https://api.x.ai/v1/responses');
  assert.strictEqual(init.headers.authorization, 'Bearer KEY');
  assert.strictEqual(body.model, 'grok-4.7');
  assert.strictEqual(body.store, false, 'no stored response to fetch later');
  const [img, txt] = body.input[0].content;
  assert.deepStrictEqual([img.type, img.image_url], ['input_image', `data:image/jpeg;base64,${JPEG.toString('base64')}`]);
  assert.deepStrictEqual([txt.type, txt.text], ['input_text', 'Read it.']);
  assert.deepStrictEqual([body.text.format.type, body.text.format.name, body.text.format.strict], ['json_schema', 'label', true]);
  assert.strictEqual(body.text.format.schema.additionalProperties, false);
  assert.ok(!('$schema' in body.text.format.schema));
});

test('Grok answers that are not usable: invalid JSON, off-schema, refusal → nothing parsed; an HTTP error throws', async () => {
  const read = (body, status = 200) => xaiReader({ apiKey: 'k', fetchImpl: fakeFetch(status, body) }).readImage({ jpeg: JPEG, instructions: 'x', schema: Schema });
  assert.strictEqual((await read({ output_text: 'not json' })).parsed, null);
  assert.strictEqual((await read({ output_text: '{"readable":true,"price_cents":1.5,"category":null}' })).parsed, null, 'not an integer');
  assert.strictEqual((await read({ output_text: '{"readable":true,"price_cents":1,"category":"Vinho"}' })).parsed, null, 'not on the list');
  const refusal = await read({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] });
  assert.deepStrictEqual([refusal.parsed, refusal.refused], [null, true]);
  await assert.rejects(read({ error: { message: 'Incorrect API key' } }, 401), /xai 401: Incorrect API key/);
});

test('jsonSchema: no $schema and no ±2^53 integer bounds; nullable and enums kept', () => {
  const s = jsonSchema(Schema);
  assert.ok(!JSON.stringify(s).includes('9007199254740991'));
  assert.deepStrictEqual(s.required, ['readable', 'price_cents', 'category']);
  assert.match(JSON.stringify(s.properties.category), /"Leite","Café"/);
});

test('AI_PROVIDER picks any provider; AI_MODEL, AI_API_KEY, AI_BASE_URL and AI_PRICE_* complete it', () => {
  const env = (o) => ({ AI_MONTHLY_CAP_USD: '2', ...o });
  // Claude by configuration, its own model and price; AI_PROVIDER wins over an XAI key.
  const c = photoReader(env({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'a', XAI_API_KEY: 'x', AI_MODEL: 'claude-haiku-5-5' }));
  assert.deepStrictEqual([c.provider, c.model, c.price], ['anthropic', 'claude-haiku-5-5', { input: 0.1, output: 0.5 }]);
  assert.strictEqual(photoReader(env({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'a' })).model, 'claude-opus-5-5', 'default Claude model');
  // OpenAI-compatible presets: a model must be named (no guessing), the key from AI_API_KEY or the provider's variable.
  assert.match(aiConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'o' }).off, /no AI_MODEL/);
  assert.match(aiConfig({ AI_PROVIDER: 'gemini', AI_MODEL: 'g' }).off, /no key/);
  assert.match(aiConfig({ AI_PROVIDER: 'nope' }).off, /unknown AI_PROVIDER/);
  assert.match(aiConfig({ AI_PROVIDER: 'compatible', AI_MODEL: 'm', AI_API_KEY: 'k' }).off, /no AI_BASE_URL/);
  const o = photoReader(env({ AI_PROVIDER: 'OpenAI', OPENAI_API_KEY: 'o', AI_MODEL: 'some-model', AI_PRICE_INPUT: '0.4', AI_PRICE_OUTPUT: '1.6' }));
  assert.deepStrictEqual([o.provider, o.model, o.price], ['openai', 'some-model', { input: 0.4, output: 1.6 }]);
  assert.deepStrictEqual(aiConfig({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'g', AI_MODEL: 'm' }).price, { input: 5, output: 25 }, 'no price given: counted dear');
  // A local model needs no key and costs nothing; a compatible server is just a URL.
  const l = aiConfig({ AI_PROVIDER: 'ollama', AI_MODEL: 'llava' });
  assert.deepStrictEqual([l.baseUrl, l.price], ['http://127.0.0.1:11434/v1', { input: 0, output: 0 }]);
  assert.strictEqual(aiConfig({ AI_PROVIDER: 'compatible', AI_MODEL: 'm', AI_BASE_URL: 'http://h:8000/v1/' }).baseUrl, 'http://h:8000/v1');
  assert.strictEqual(aiOn(env({ AI_PROVIDER: 'ollama', AI_MODEL: 'llava' })), true);
  assert.strictEqual(aiOn(env({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'o' })), false, 'incomplete: off');
  assert.strictEqual(photoReader({ AI_PROVIDER: 'xai', AI_API_KEY: 'x', AI_MODEL: 'grok-4.3' }).price.input, 1.25);
});

test('OpenAI-compatible request: image and text, strict JSON schema; answer parsed, refusal and errors handled', async () => {
  const f = fakeFetch(200, { choices: [{ message: { content: '```json\n{"readable":true,"price_cents":249,"category":"Café"}\n```' } }], usage: { prompt_tokens: 900, completion_tokens: 30 } });
  const reader = photoReader({ AI_PROVIDER: 'openai', AI_API_KEY: 'KEY', AI_MODEL: 'm1' }, { fetchImpl: f });
  const r = await reader.readImage({ jpeg: JPEG, instructions: 'Read it.', schema: Schema, name: 'label', maxTokens: 500 });
  assert.deepStrictEqual(r, { parsed: { readable: true, price_cents: 249, category: 'Café' }, usage: { input_tokens: 900, output_tokens: 30 }, refused: false });
  const { url, init, body } = f.calls[0];
  assert.strictEqual(url, 'https://api.openai.com/v1/chat/completions');
  assert.strictEqual(init.headers.authorization, 'Bearer KEY');
  assert.deepStrictEqual([body.model, body.max_completion_tokens, body.max_tokens], ['m1', 500, undefined]);
  const [img, txt] = body.messages[0].content;
  assert.deepStrictEqual([img.type, img.image_url.url, txt.text], ['image_url', `data:image/jpeg;base64,${JPEG.toString('base64')}`, 'Read it.']);
  assert.deepStrictEqual([body.response_format.type, body.response_format.json_schema.name, body.response_format.json_schema.strict], ['json_schema', 'label', true]);
  assert.ok(!('$schema' in body.response_format.json_schema.schema));

  const local = fakeFetch(200, { choices: [{ message: { content: '{"readable":false,"price_cents":null,"category":null}' } }] });
  const lr = await photoReader({ AI_PROVIDER: 'ollama', AI_MODEL: 'llava' }, { fetchImpl: local }).readImage({ jpeg: JPEG, instructions: 'x', schema: Schema, maxTokens: 9 });
  assert.deepStrictEqual([lr.parsed.readable, lr.usage], [false, { input_tokens: 0, output_tokens: 0 }]);
  assert.strictEqual(local.calls[0].init.headers.authorization, undefined, 'no key, no header');
  assert.strictEqual(local.calls[0].body.max_tokens, 9);

  const read = (body, status = 200) => chatReader({ apiKey: 'k', model: 'm', baseUrl: 'http://h/v1', fetchImpl: fakeFetch(status, body) }).readImage({ jpeg: JPEG, instructions: 'x', schema: Schema });
  const refusal = await read({ choices: [{ message: { content: null, refusal: 'no' } }] });
  assert.deepStrictEqual([refusal.parsed, refusal.refused], [null, true]);
  assert.strictEqual((await read({ choices: [{ message: { content: 'nope' } }] })).parsed, null);
  await assert.rejects(read([{ error: { message: 'API key not valid' } }], 400), /compatible 400: API key not valid/);
});
