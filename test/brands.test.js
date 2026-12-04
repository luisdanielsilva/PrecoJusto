const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { ownBrandChain, earnsCents } = require('../src/brands');

test('own brands map to their chain (by brand, case-insensitive, or by name when no brand); national brands earn', async (t) => {
  const { db } = await startApp(t);
  db.prepare(`INSERT INTO products (ean, name, brand) VALUES
    ('1000000000001', 'Leite UHT', 'Milbona'), ('1000000000002', 'Azeite', 'hacendado'), ('1000000000003', 'Leite meio-gordo', 'Mimosa'),
    ('1000000000004', 'Pingo Doce iogurte natural', NULL), ('1000000000005', 'Coca-Cola', 'Coca-Cola, The Coca-Cola Company')`).run();
  assert.strictEqual(ownBrandChain(db, '1000000000001'), 'Lidl');
  assert.strictEqual(ownBrandChain(db, '1000000000002'), 'Mercadona');
  assert.strictEqual(ownBrandChain(db, '1000000000003'), null);
  assert.strictEqual(ownBrandChain(db, '1000000000004'), 'Pingo Doce');
  assert.deepStrictEqual(['1000000000001', '1000000000003', '1000000000005'].map((e) => earnsCents(db, e)), [false, true, true]);
});
