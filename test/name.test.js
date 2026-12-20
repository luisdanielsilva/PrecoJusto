const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { enrichProduct } = require('../src/off');
const found = require('./fixtures/off/found.json');

const H = { headers: { 'Tailscale-User-Login': 'a@x' } };
async function setup(t) {
  const ctx = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  await ctx.post('/api/scan', { code: '5000112637922' }, H);
  return ctx;
}

test('saving a name (with optional brand and size) marks it as typed by the user', async (t) => {
  const { post } = await setup(t);
  const res = await post('/api/product/5000112637922/name', { name: '  Refrigerante   cola ', brand: 'Marca X', quantity: '330 ml' }, H);
  assert.strictEqual(res.status, 200);
  const { product } = await res.json();
  assert.strictEqual(product.name, 'Refrigerante cola');
  assert.strictEqual(product.name_source, 'user');
  assert.strictEqual(product.brand, 'Marca X');
  assert.strictEqual(product.quantity, '330 ml');
});

test('empty, too short or too long names are rejected', async (t) => {
  const { post } = await setup(t);
  for (const name of ['', ' ', 'a', 'x'.repeat(121), null, 42]) {
    const res = await post('/api/product/5000112637922/name', { name }, H);
    assert.strictEqual(res.status, 400, JSON.stringify(name));
  }
});

test('Open Food Facts never overwrites the typed name afterwards', async (t) => {
  const { db, post } = await setup(t);
  await post('/api/product/5000112637922/name', { name: 'Cola da casa' }, H);
  await enrichProduct(db, '5000112637922', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => found }) });
  assert.strictEqual(db.prepare('SELECT name FROM products').pluck().get(), 'Cola da casa');
});

test('naming an unknown barcode is 404; it needs a known user', async (t) => {
  const { post } = await setup(t);
  assert.strictEqual((await post('/api/product/5601234567892/name', { name: 'X y' }, H)).status, 404);
  assert.strictEqual((await post('/api/product/5000112637922/name', { name: 'X y' })).status, 401);
});

test('a typed size with the letter O instead of zero is refused, in pt-PT, and nothing is saved', async (t) => {
  const { post, get } = await setup(t);
  const res = await post('/api/product/5000112637922/name', { name: 'Vinho branco', quantity: 'O,75' }, H);
  assert.strictEqual(res.status, 400);
  const body = await res.json();
  assert.strictEqual(body.error, 'bad_size');
  assert.match(body.message, /algarismo 0 \(zero\), não a letra O/);
  const ok = await post('/api/product/5000112637922/name', { name: 'Vinho branco', quantity: '0,75 L' }, H);
  assert.strictEqual((await ok.json()).product.quantity, '0,75 L');
});

test('a size with the letter O from Open Food Facts is dropped', () => {
  const { toFields } = require('../src/off');
  assert.strictEqual(toFields({ product_name: 'Vinho', quantity: 'O,75 L' }).quantity, null);
  assert.strictEqual(toFields({ product_name: 'Vinho', quantity: '75 cl' }).quantity, '75 cl');
});

test('a size with the letter O read from a shelf label is dropped; the rest of the label still fills the product', async (t) => {
  const { post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  const res = await post('/api/scan', { code: '5000112637922', label: { name: 'Vinho branco', quantity: 'O,75' } }, H);
  const { product } = await res.json();
  assert.strictEqual(product.name, 'Vinho branco');
  assert.strictEqual(product.quantity, null);
});
