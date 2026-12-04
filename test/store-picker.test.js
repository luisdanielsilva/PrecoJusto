const { test } = require('node:test');
const assert = require('node:assert');

test('store search matches every word, ignoring accents and case', async () => {
  const { filterStores, fold } = await import('../public/js/store-picker.mjs');
  const stores = [
    { name: 'Continente Bom Dia', chain: 'Continente', address: 'Rua de Abraão', city: 'Braga' },
    { name: 'Lidl', chain: 'Lidl', address: 'Avenida Robert Smith 2', city: 'Braga' },
    { name: 'Intermarché', chain: 'Intermarché', address: null, city: 'Caldas das Taipas' },
  ];
  assert.strictEqual(fold('Abraão'), 'abraao');
  assert.deepStrictEqual(filterStores(stores, 'abraao').map((s) => s.name), ['Continente Bom Dia']);
  assert.deepStrictEqual(filterStores(stores, 'INTERMARCHE').map((s) => s.name), ['Intermarché']);
  assert.deepStrictEqual(filterStores(stores, 'lidl robert').map((s) => s.name), ['Lidl']);
  assert.deepStrictEqual(filterStores(stores, 'lidl abraao'), []);
  assert.strictEqual(filterStores(stores, '  ').length, 3);
});
