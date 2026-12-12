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
  const fetchImpl = async (url, init) => { sent.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  attachTelegram(events, db, { config: { token: 'T0K', chatId: '42' }, webhook: null, fetchImpl, appUrl: 'https://example.org/precojusto', ...opts });
  return { db, events, sent };
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('off without both the token and the chat id', () => {
  assert.strictEqual(telegramConfig({}), null);
  assert.strictEqual(telegramConfig({ TELEGRAM_BOT_TOKEN: 'x' }), null);
  assert.deepStrictEqual(telegramConfig({ TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_CHAT_ID: '1' }), { token: 'x', chatId: '1' });
  assert.strictEqual(attachTelegram(new EventEmitter(), null, { config: null, webhook: null }), false);
});

function addPrice(db, ean, userId, cents) {
  db.prepare("INSERT OR IGNORE INTO stores (id, name, chain, lat, lon) VALUES ('s1', 'Loja Secreta', 'Continente', 41.5, -8.4)").run();
  return db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, ?, ?, 's1', ?, '2026-12-07')").run(`c${userId}-${cents}`, userId, ean, cents).lastInsertRowid;
}

test('a new product is announced with its first saved price and the alias of who saved it (never their name, email or shop)', async () => {
  const { db, events, sent } = setup();
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('Luís', 'Poupador', 'l@example.com')").run();
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('Rui', 'Outro', 'r@example.com')").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5601312002888')").run();
  events.emit('product:created', { ean: '5601312002888' }, { userId: 1 });
  events.emit('product:off-done', '5601312002888');
  await tick(80);
  assert.strictEqual(sent.length, 0, 'a scan alone sends nothing');
  db.prepare("UPDATE products SET name = 'Leite <Meio> Gordo', brand = 'Mimosa', quantity = '1 L', off_status = 'found' WHERE ean = '5601312002888'").run();
  const id = addPrice(db, '5601312002888', 1, 95);
  events.emit('purchase:created', id);
  events.emit('purchase:created', id);
  events.emit('purchase:created', addPrice(db, '5601312002888', 2, 99));
  await tick();
  assert.strictEqual(sent.length, 1, 'once, with the first price');
  assert.strictEqual(sent[0].url, 'https://api.telegram.org/botT0K/sendMessage');
  assert.strictEqual(sent[0].body.chat_id, '42');
  assert.match(sent[0].body.text, /<b>Leite &lt;Meio&gt; Gordo<\/b>\nMimosa · 1 L\nCódigo de barras: <code>5601312002888<\/code>\nPreço: 0,95 €\nAdicionado por: Poupador/);
  assert.match(sent[0].body.text, /https:\/\/example\.org\/precojusto\/#\/p\/5601312002888/);
  assert.doesNotMatch(sent[0].body.text, /Luís|example\.com|Loja Secreta|Continente|ainda sem preço/);
});

test('a product that already had a price before this change is not announced again; a scan with no price never is', async () => {
  const { db, events, sent } = setup({ waitMs: 30 });
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('Luís', 'Poupador', 'l@example.com')").run();
  db.prepare("INSERT INTO products (ean, announced_at) VALUES ('5601312002888', '2026-12-01T10:00:00Z')").run();
  events.emit('purchase:created', addPrice(db, '5601312002888', 1, 95));
  db.prepare("INSERT INTO products (ean) VALUES ('5601312097594')").run();
  events.emit('product:created', { ean: '5601312097594' }, { userId: 1 });
  await tick(80);
  assert.strictEqual(sent.length, 0);
});

test('message text: the barcode is always there, named or not', () => {
  assert.match(newProductMessage({ ean: '123', name: 'X' }, { priceCents: 199 }), /Código de barras: <code>123<\/code>/);
});

test('a new account is announced with its alias and email, once the alias is picked', async () => {
  const { db, events, sent } = setup();
  db.prepare("INSERT INTO users (name, email) VALUES ('Novo membro', 'nova<x>@example.com')").run();
  events.emit('user:created', 1);
  await tick();
  assert.strictEqual(sent.length, 0, 'waits for the alias');
  db.prepare("UPDATE users SET alias = 'Poupadora' WHERE id = 1").run();
  events.emit('user:alias', 1);
  events.emit('user:alias', 1);
  await tick();
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].body.text, /Novo membro no Preços<\/b>\nAlcunha: <b>Poupadora<\/b>\nEmail: nova&lt;x&gt;@example\.com/);
});

test('a new account without an alias within the wait: sent anyway, saying so; a later alias change sends nothing', async () => {
  const { db, events, sent } = setup({ waitMs: 30 });
  db.prepare("INSERT INTO users (name, email) VALUES ('Novo membro', 'n@example.com')").run();
  events.emit('user:created', 1);
  await tick(80);
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].body.text, /Alcunha: <i>ainda sem alcunha<\/i>\nEmail: n@example\.com/);
  events.emit('user:alias', 1);
  await tick();
  assert.strictEqual(sent.length, 1);
});

test('webhook: off without a URL; on with it (the auth header is optional)', () => {
  const { webhookConfig } = require('../src/telegram');
  assert.strictEqual(webhookConfig({}), null);
  assert.strictEqual(webhookConfig({ GROKBOT_WEBHOOK_URL: 'not a url' }), null);
  assert.deepStrictEqual(webhookConfig({ GROKBOT_WEBHOOK_URL: 'https://hook.example/x', GROKBOT_WEBHOOK_AUTH: 'Bearer s' }), { url: 'https://hook.example/x', auth: 'Bearer s' });
});

test('the same messages go to the webhook as plain text, with the event name and the Authorization header', async () => {
  const { db, events, sent } = setup({ webhook: { url: 'https://hook.example/x', auth: 'Bearer s3cret' } });
  const hook = () => sent.filter((s) => s.url === 'https://hook.example/x');
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('Luís', 'Poupador', 'l@example.com')").run();
  db.prepare("INSERT INTO products (ean, name, brand) VALUES ('5601312002888', 'Leite <Meio> & Gordo', 'Mimosa')").run();
  events.emit('purchase:created', addPrice(db, '5601312002888', 1, 95));
  await tick();
  assert.strictEqual(sent.length, 2, 'Telegram and the webhook');
  assert.strictEqual(hook().length, 1);
  assert.strictEqual(hook()[0].headers.authorization, 'Bearer s3cret');
  assert.strictEqual(hook()[0].body.event, 'new_product');
  assert.match(hook()[0].body.message, /^🆕 Novo produto no Preços\nLeite <Meio> & Gordo\nMimosa\nCódigo de barras: 5601312002888\nPreço: 0,95 €\nAdicionado por: Poupador/);
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('N', 'Nova', 'n@example.com')").run();
  events.emit('user:created', 2);
  events.emit('user:alias', 2);
  await tick();
  assert.deepStrictEqual(hook()[1].body, { event: 'new_member', message: '👤 Novo membro no Preços\nAlcunha: Nova\nEmail: n@example.com' });
});

test('the webhook works alone, and a failing webhook does not stop Telegram', async () => {
  const db = openDb(':memory:'); migrate(db);
  const events = new EventEmitter();
  const sent = []; const errors = [];
  const fetchImpl = async (url, init) => { sent.push(url); return url.includes('hook') ? { ok: false, status: 500 } : { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  assert.strictEqual(attachTelegram(events, db, { config: null, webhook: { url: 'https://hook.example/x', auth: '' }, fetchImpl, log: { error: (m) => errors.push(m) } }), true);
  db.prepare("INSERT INTO users (name, alias, email) VALUES ('Luís', 'Poupador', 'l@example.com')").run();
  db.prepare("INSERT INTO products (ean) VALUES ('5601312002888')").run();
  events.emit('purchase:created', addPrice(db, '5601312002888', 1, 95));
  await tick();
  assert.deepStrictEqual(sent, ['https://hook.example/x']);
  assert.deepStrictEqual(errors, ['webhook: webhook 500']);
  const both = setup({ webhook: { url: 'https://hook.example/x' }, fetchImpl, log: { error: () => {} } });
  both.db.prepare("INSERT INTO users (name, alias, email) VALUES ('Luís', 'Poupador', 'l@example.com')").run();
  both.db.prepare("INSERT INTO products (ean) VALUES ('5601312002888')").run();
  both.events.emit('purchase:created', addPrice(both.db, '5601312002888', 1, 95));
  await tick();
  assert.ok(sent.includes('https://api.telegram.org/botT0K/sendMessage'));
});
