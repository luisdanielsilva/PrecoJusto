const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { proposeBasket, saveProposal, approveBasket, isOwnBrand } = require('../src/basket-index');

test('proposal: national brands sold by 3+ chains in Braga; own brands and 2-chain products left out; approval replaces the old basket', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare(`INSERT INTO stores (id, chain, name, city, lat, lon) VALUES ('l','Lidl','L',NULL,41.5,-8.4), ('c','Continente','C','Braga',41.5,-8.4),
    ('p','Pingo Doce','P','Braga',41.5,-8.4), ('g','Mercadona','M','Guimarães',41.4,-8.3)`).run();
  db.prepare(`INSERT INTO products (ean, name, brand) VALUES ('1000000000001','Leite Mimosa','Mimosa'), ('1000000000002','Azeite Gallo','Gallo'),
    ('1000000000003','Iogurte Pingo Doce','Pingo Doce'), ('1000000000004','Coca-Cola','Coca-Cola')`).run();
  const day = new Date().toISOString().slice(0, 10);
  let n = 0;
  const v = (ean, store) => db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day, status) VALUES (?, 1, ?, ?, 100, ?, 'verified')").run(`bi-${++n}-xxxxxxxx`, ean, store, day);
  for (const s of ['l', 'c', 'p']) { v('1000000000001', s); v('1000000000003', s); }       // Mimosa ✓, own brand ✗
  v('1000000000002', 'l'); v('1000000000002', 'c');                                          // only 2 chains
  v('1000000000004', 'c'); v('1000000000004', 'p'); v('1000000000004', 'g');               // 3rd chain is in Guimarães
  const p = proposeBasket(db);
  assert.deepStrictEqual(p.items.map((i) => i.name), ['Leite Mimosa']);
  const id1 = saveProposal(db, p);
  approveBasket(db, id1);
  const id2 = saveProposal(db, p);
  approveBasket(db, id2);
  assert.deepStrictEqual(db.prepare('SELECT id, status FROM baskets ORDER BY id').all(), [{ id: id1, status: 'retired' }, { id: id2, status: 'approved' }]);
  assert.strictEqual(isOwnBrand('Hacendado', 'Leite'), true);
});
