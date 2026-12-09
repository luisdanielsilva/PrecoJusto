// Photo reading by AI: Grok (xAI) when XAI_API_KEY is set, else Claude, else off (owner, 2026-12-09). No network here.
const { test } = require('node:test');
const assert = require('node:assert');
const { z } = require('zod');
const { photoReader, xaiReader, aiOn, capUsd, jsonSchema } = require('../src/ai');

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
  assert.deepStrictEqual(photoReader({ XAI_API_KEY: 'x', XAI_MODEL: 'grok-9' }).price, { input: 2, output: 6 }, 'unknown model: the dearest known rate');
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
