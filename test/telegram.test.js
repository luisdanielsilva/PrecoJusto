// New products → a Telegram message to the owner (owner, 2026-12-06).
const { test } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { openDb, migrate } = require('../src/db');
const { attachTelegram, telegramConfig, newProductMessage } = require('../src/telegram');

function setup(opts = {}) {
  const db = openDb(':memory:');
  migrate(db);
  const events = new EventEmitter();
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  attachTelegram(events, db, { config: { token: 'T0K', chatId: '42' }, fetchImpl, appUrl: 'https://example.org/precojusto', ...opts });
  return { db, events, sent };
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('off without both the token and the chat id', () => {
  assert.strictEqual(telegramConfig({}), null);
  assert.strictEqual(telegramConfig({ TELEGRAM_BOT_TOKEN: 'x' }), null);
  assert.deepStrictEqual(telegramConfig({ TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_CHAT_ID: '1' }), { token: 'x', chatId: '1' });
  assert.strictEqual(attachTelegram(new EventEmitter(), null, { config: null }), false);
});

test('a new product is announced once its Open Food Facts lookup ends, with its name and who added it (never their email)', async () => {
  const { db, events, sent } = setup();
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('Luís', 'Poupador', 'l@example.com')").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5601312002888')").run();
  events.emit('product:created', { ean: '5601312002888' }, { userId: 1 });
  await tick();
  assert.strictEqual(sent.length, 0, 'waits for the lookup');
  db.prepare("UPDATE products SET name = 'Leite <Meio> Gordo', brand = 'Mimosa', quantity = '1 L', off_status = 'found' WHERE ean = '5601312002888'").run();
  events.emit('product:off-done', '5601312002888');
  events.emit('product:off-done', '5601312002888');
  await tick();
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].url, 'https://api.telegram.org/botT0K/sendMessage');
  assert.strictEqual(sent[0].body.chat_id, '42');
  assert.match(sent[0].body.text, /<b>Leite &lt;Meio&gt; Gordo<\/b>\nMimosa · 1 L\nCódigo 5601312002888 · Open Food Facts: sim/);
  assert.match(sent[0].body.text, /https:\/\/example\.org\/precojusto\/#\/p\/5601312002888/);
  assert.match(sent[0].body.text, /Adicionado por: Luís \(Poupador\)/);
  assert.doesNotMatch(sent[0].body.text, /example\.com/);
});

test('no answer from Open Food Facts: sent anyway after the wait', async () => {
  const { db, events, sent } = setup({ waitMs: 30 });
  db.prepare("INSERT INTO products (ean) VALUES ('5601312002888')").run();
  events.emit('product:created', { ean: '5601312002888' });
  await tick(80);
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].body.text, /<i>sem nome<\/i>[\s\S]*Open Food Facts: ainda sem resposta/);
});

test('message text: not in Open Food Facts', () => {
  assert.match(newProductMessage({ ean: '1', name: 'X', off_status: 'not_found' }), /Open Food Facts: não/);
});
