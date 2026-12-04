const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { lineKey, learnLine, knownEan, applyKnownLines } = require('../src/line-map');

test('line text is normalised (case, accents, punctuation, spaces)', () => {
  assert.strictEqual(lineKey(' Leite  m.g. Mimosa-1L '), 'LEITE M G MIMOSA 1L');
  assert.strictEqual(lineKey('PÃO FORMA'), lineKey('pao forma'));
});

test('after one confirmation the same line at the same chain maps by itself; another chain does not', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare("INSERT INTO products (ean) VALUES ('5601234567892')").run();
  learnLine(db, 'Continente', 'LEITE MG MIM 1L', '5601234567892', 1);
  assert.strictEqual(knownEan(db, 'Continente', 'leite mg mim 1l'), '5601234567892');
  assert.strictEqual(knownEan(db, 'Pingo Doce', 'LEITE MG MIM 1L'), null);
  const { lastInsertRowid: rid } = db.prepare("INSERT INTO receipts (user_id, chain) VALUES (1, 'Continente')").run();
  db.prepare("INSERT INTO receipt_lines (receipt_id, position, text, price_cents) VALUES (?, 1, 'LEITE MG MIM 1L', 89), (?, 2, 'PAO FORMA', 129)").run(rid, rid);
  assert.strictEqual(applyKnownLines(db, rid), 1);
  assert.deepStrictEqual(db.prepare('SELECT text, ean FROM receipt_lines ORDER BY position').all(), [{ text: 'LEITE MG MIM 1L', ean: '5601234567892' }, { text: 'PAO FORMA', ean: null }]);
});
