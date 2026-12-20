// Own-brand equivalents (owner, 2026-12-20): the AI proposes, the owner decides on Telegram, from Cursor or in the app.
const { test } = require('node:test');
const assert = require('node:assert');
const { openDb, migrate } = require('../src/db');
const { startApp } = require('./helpers');
const eq = require('../src/equivalents');

const H = { headers: { 'Tailscale-User-Login': 'a@x' } };
const KEY = 'test-key';

function seed(db) {
  const add = db.prepare('INSERT INTO products (ean, name, brand, quantity, category_group) VALUES (?, ?, ?, ?, ?)');
  add.run('1000000000001', 'Leite Meio Gordo', 'Continente', '1 L', 'Leite');
  add.run('1000000000002', 'Leite Meio Gordo', 'Pingo Doce', '1 l', 'Leite');
  add.run('1000000000003', 'Leite Magro', 'Continente', '1 L', 'Leite');             // same chain as 001: never paired with it
  add.run('1000000000004', 'Muesli crocante', 'Auchan', '500 g', 'Cereais');          // another group
  add.run('1000000000005', 'Leite em pó', 'Milbona', '400 g', 'Leite');               // kg vs L: not paired with the litres
  add.run('1000000000006', 'Leite Meio Gordo', 'Mimosa', '1 L', 'Leite');            // a national brand: not own-brand
}
const pairsOf = (list) => list.map(([a, b]) => `${a.ean.slice(-1)}-${b.ean.slice(-1)}`).sort();

function fakeClient(answers) {
  const asked = [];
  return {
    asked, model: 'fake', price: { input: 1, output: 1 },
    async readText({ instructions }) {
      asked.push(instructions);
      return { parsed: answers.shift() ?? null, usage: { input_tokens: 1000, output_tokens: 100 } };
    },
  };
}

test('candidates: own-brand products of different chains, same group, sizes of the same kind', () => {
  const db = openDb(':memory:'); migrate(db); seed(db);
  assert.deepStrictEqual(pairsOf(eq.candidatePairs(db)), ['1-2', '2-3']);
});

test('the AI answer decides: a likely pair is proposed and sent, the rest is stored and never asked again; the spend is counted', async () => {
  const db = openDb(':memory:'); migrate(db); seed(db);
  const sent = [];
  const client = fakeClient([
    { equivalent: true, confidence: 'high', reasons: 'Mesmo leite meio-gordo, 1 L.' },
    { equivalent: false, confidence: 'high', reasons: 'Meio-gordo e magro são diferentes.' },
  ]);
  const r = await eq.proposeEquivalents(db, { client, capUsd: 2, notify: async (_db, id) => sent.push(id) });
  assert.deepStrictEqual(r, { asked: 2, proposed: 1 });
  assert.deepStrictEqual(db.prepare('SELECT ean_a, ean_b, status, confidence FROM equivalents ORDER BY id').all().map((x) => ({ ...x })), [
    { ean_a: '1000000000001', ean_b: '1000000000002', status: 'proposed', confidence: 'high' },
    { ean_a: '1000000000002', ean_b: '1000000000003', status: 'not_equivalent', confidence: 'high' },
  ]);
  assert.strictEqual(sent.length, 1);
  assert.match(client.asked[0], /Cadeia: Continente[\s\S]*Cadeia: Pingo Doce/);
  assert.ok(db.prepare('SELECT micro_usd FROM api_spend').pluck().get() > 0);
  const again = await eq.proposeEquivalents(db, { client: fakeClient([]), capUsd: 2, notify: async () => {} });
  assert.deepStrictEqual(again, { asked: 0, proposed: 0 });
});

test('low confidence is not sent; off without a cap; stops at the cap', async () => {
  const db = openDb(':memory:'); migrate(db); seed(db);
  assert.match((await eq.proposeEquivalents(db, { client: fakeClient([]), capUsd: 0 })).skipped, /off/);
  db.prepare("INSERT INTO api_spend (month, micro_usd, calls, input_tokens, output_tokens) VALUES (?, 3000000, 1, 0, 0)").run(new Date().toISOString().slice(0, 7));
  assert.match((await eq.proposeEquivalents(db, { client: fakeClient([]), capUsd: 2 })).skipped, /cap/);
  db.prepare('DELETE FROM api_spend').run();
  const sent = [];
  await eq.proposeEquivalents(db, { client: fakeClient([{ equivalent: true, confidence: 'low', reasons: 'Talvez.' }, null]), capUsd: 2, notify: async (_d, id) => sent.push(id) });
  assert.strictEqual(sent.length, 0);
  assert.strictEqual(db.prepare("SELECT status FROM equivalents").pluck().get(), 'not_equivalent');
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM equivalents').pluck().get(), 1, 'an unreadable answer is asked again another day');
});

function proposedPair(db) {
  seed(db);
  return Number(db.prepare("INSERT INTO equivalents (ean_a, ean_b, status, confidence, reasons) VALUES ('1000000000001', '1000000000002', 'proposed', 'high', 'Mesmo <leite>.')").run().lastInsertRowid);
}

test('the proposal: Telegram with Aprovar / Rejeitar buttons, the Cursor webhook with signed links', async () => {
  const db = openDb(':memory:'); migrate(db);
  const id = proposedPair(db);
  db.prepare("INSERT INTO users (name) VALUES ('Dono')").run();
  db.prepare("INSERT INTO stores (id, name, chain, lat, lon) VALUES ('s', 'L', 'Continente', 0, 0)").run();
  db.prepare("INSERT INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES ('c1-xxxxxxxx', 1, '1000000000001', 's', 79, '2026-12-20')").run();
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 77 } }) }; };
  await eq.notifyProposal(db, id, { tg: { token: 'T', chatId: '42' }, hook: { url: 'https://hook.example/x', auth: 'Bearer s' }, fetchImpl, appUrl: 'https://example.org/precojusto' });
  const [tg, hook] = calls;
  assert.match(tg.body.text, /Equivalentes\?<\/b> \(confiança: alta\)\n<b>Continente<\/b>: Leite Meio Gordo · 1 L · 0,79 €\n<b>Pingo Doce<\/b>: Leite Meio Gordo · 1 l\nPorquê: Mesmo &lt;leite&gt;\./);
  assert.deepStrictEqual(tg.body.reply_markup.inline_keyboard, [[{ text: '✅ Aprovar', callback_data: `eq:${id}:approve` }, { text: '❌ Rejeitar', callback_data: `eq:${id}:reject` }]]);
  assert.strictEqual(db.prepare('SELECT telegram_message_id FROM equivalents WHERE id = ?').pluck().get(id), 77);
  assert.strictEqual(hook.body.event, 'equivalent_proposed');
  assert.strictEqual(hook.body.pair_id, id);
  assert.match(hook.body.approve_url, new RegExp(`^https://example\\.org/precojusto/equivalente/${id}/approve\\?exp=\\d+&sig=`));
  assert.match(hook.body.message, /Mesmo <leite>\.\nAprovar: https:[^\n]+\nRejeitar: https:/);
});

test('signed links: only that pair and action, not after they expire', () => {
  const now = Date.UTC(2026, 11, 20);
  const url = new URL(eq.decisionLink(5, 'approve', { appUrl: 'https://x/', now, key: KEY }));
  const exp = url.searchParams.get('exp'), sig = url.searchParams.get('sig');
  assert.strictEqual(eq.checkLink(5, 'approve', exp, sig, { now, key: KEY }), true);
  assert.strictEqual(eq.checkLink(5, 'reject', exp, sig, { now, key: KEY }), false);
  assert.strictEqual(eq.checkLink(6, 'approve', exp, sig, { now, key: KEY }), false);
  assert.strictEqual(eq.checkLink(5, 'approve', exp, sig, { now: now + 31 * 86400000, key: KEY }), false);
  assert.strictEqual(eq.checkLink(5, 'approve', exp, sig, { now, key: 'other' }), false);
});

test('a tap on Telegram decides, only in the owner\'s chat; the message then shows the decision without buttons', async () => {
  const db = openDb(':memory:'); migrate(db);
  const id = proposedPair(db);
  db.prepare("UPDATE equivalents SET telegram_message_id = 9 WHERE id = ?").run(id);
  db.prepare("INSERT INTO users (name, is_admin) VALUES ('Dono', 1)").run();
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ method: url.split('/').pop(), body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) }; };
  const tg = { token: 'T', chatId: '42' };
  await eq.handleTap(db, { id: 'q1', data: `eq:${id}:approve`, message: { chat: { id: 666 } } }, { tg, fetchImpl });
  assert.strictEqual(db.prepare('SELECT status FROM equivalents').pluck().get(), 'proposed');
  assert.strictEqual(calls.at(-1).body.text, 'Sem permissão.');
  await eq.handleTap(db, { id: 'q2', data: `eq:${id}:approve`, message: { chat: { id: 42 } } }, { tg, fetchImpl });
  const row = db.prepare('SELECT status, decided_via, decided_by FROM equivalents').get();
  assert.deepStrictEqual({ ...row }, { status: 'approved', decided_via: 'telegram', decided_by: 1 });
  const edit = calls.find((c) => c.method === 'editMessageText');
  assert.strictEqual(edit.body.message_id, 9);
  assert.match(edit.body.text, /<b>✅ Aprovado<\/b>$/);
  assert.strictEqual(edit.body.reply_markup, undefined);
});

test('from Cursor: opening the link only shows the pair; a POST with a valid signature decides; a bad one is refused', async (t) => {
  const { db, get, call } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  db.prepare('UPDATE users SET is_admin = 1 WHERE id = 1').run();
  const id = proposedPair(db);
  const link = new URL(eq.decisionLink(id, 'reject', { appUrl: 'http://h/' }));
  const path = link.pathname + link.search;
  const page = await get(path);
  assert.strictEqual(page.status, 200);
  assert.match(await page.text(), /Rejeitar: são equivalentes\?[\s\S]*<form method="post" action="reject\?exp=\d+&amp;sig=/); // relative: works under /precojusto/
  assert.strictEqual(db.prepare('SELECT status FROM equivalents').pluck().get(), 'proposed', 'opening is not deciding');
  const bad = await call('POST', path.replace('sig=', 'sig=x'));
  assert.strictEqual(bad.status, 403);
  const ok = await call('POST', path);
  assert.deepStrictEqual(await ok.json(), { ok: true, id, status: 'rejected' });
  assert.strictEqual(db.prepare('SELECT decided_via FROM equivalents').pluck().get(), 'link');
  const other = await call('POST', path.replace('/reject?', '/approve?'));
  assert.strictEqual(other.status, 403, 'a reject link cannot approve');
});

test('the admin page lists pairs to decide first and can change a decision; others get 403', async (t) => {
  const { db, get, post } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'r@x' }] });
  db.prepare('UPDATE users SET is_admin = 1 WHERE id = 1').run();
  const id = proposedPair(db);
  db.prepare("INSERT INTO equivalents (ean_a, ean_b, status) VALUES ('1000000000002', '1000000000003', 'not_equivalent')").run();
  const list = await (await get('/api/equivalents', H)).json();
  assert.strictEqual(list.pairs.length, 1);
  assert.strictEqual(list.pairs[0].a.chain, 'Continente');
  assert.strictEqual(list.not_equivalent, 1);
  assert.strictEqual((await get('/api/equivalents', { headers: { 'Tailscale-User-Login': 'r@x' } })).status, 403);
  const r = await post(`/api/equivalents/${id}`, { action: 'approve' }, H);
  assert.strictEqual((await r.json()).pair.status, 'approved');
  assert.strictEqual(db.prepare('SELECT decided_via FROM equivalents').pluck().get(), 'app');
  assert.strictEqual((await post(`/api/equivalents/${id}`, { action: 'maybe' }, H)).status, 400);
});
