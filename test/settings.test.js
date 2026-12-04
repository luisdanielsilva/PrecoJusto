const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');
const { unsubscribeUrl, wants } = require('../src/settings');
const { setBasketItem } = require('../src/basket');
const { sendWeekly } = require('../src/emails/send-weekly');

const A = { headers: { 'Tailscale-User-Login': 'a@x' } };

test('settings: both emails on by default; turning one off sticks', async (t) => {
  const { get, post, db } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }] });
  let s = await (await get('/api/settings', A)).json();
  assert.deepStrictEqual(s.channels.map((c) => [c.channel, c.enabled]), [['weekly', true], ['drops', true]]);
  await post('/api/settings/weekly', { enabled: false }, A);
  s = await (await get('/api/settings', A)).json();
  assert.deepStrictEqual(s.channels.map((c) => c.enabled), [false, true]);
  assert.strictEqual(wants(db, 1, 'weekly'), false);
  assert.strictEqual((await post('/api/settings/nope', { enabled: false }, A)).status, 400);
  assert.strictEqual((await post('/api/settings/weekly', { enabled: 'no' }, A)).status, 400);
});

test('unsubscribe: GET only asks; POST turns off that one email for that one user; a wrong or swapped link fails', async (t) => {
  const { base, call, db } = await startApp(t, { users: [{ name: 'Ana', login: 'a@x' }, { name: 'Rui', login: 'b@x' }] });
  const url = unsubscribeUrl(`${base}/`, 'test-secret', 1, 'weekly');
  const path = url.slice(base.length);
  const page = await call('GET', path);
  assert.strictEqual(page.status, 200);
  assert.match(await page.text(), /Deixar de receber este email\?/);
  assert.strictEqual(wants(db, 1, 'weekly'), true, 'a GET (e.g. a mail scanner) changes nothing');
  const done = await call('POST', path);
  assert.strictEqual(done.status, 200);
  assert.strictEqual(wants(db, 1, 'weekly'), false);
  assert.strictEqual(wants(db, 1, 'drops'), true, 'only that email type');
  assert.strictEqual(wants(db, 2, 'weekly'), true, 'only that user');
  assert.strictEqual((await call('POST', path.replace('u=1', 'u=2'))).status, 400, 'another user with the same signature');
  assert.strictEqual((await call('POST', path.replace('c=weekly', 'c=drops'))).status, 400, 'another email type');
  assert.strictEqual((await call('GET', '/unsubscribe?u=1&c=weekly&s=x')).status, 400);
});

test('emails: turned-off emails are not sent; sent ones carry the unsubscribe link and one-click headers', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }] });
  db.prepare("UPDATE users SET email = 'ana@example.com', tailscale_login = 'a@x'").run();
  for (const [ean, c, p] of [['1000000000001', 100, 110], ['1000000000002', 200, 190]]) {
    db.prepare('INSERT INTO products (ean, name) VALUES (?, ?)').run(ean, `P${ean.slice(-1)}`);
    setBasketItem(db, 1, ean, 'add');
    db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Continente', '2026-12-05', ?, 't')").run(ean, c);
    db.prepare("INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, 'Pingo Doce', '2026-12-05', ?, 't')").run(ean, p);
  }
  const outbox = [];
  const send = async (m) => { outbox.push(m); return { sent: true }; };
  await sendWeekly(db, { today: '2026-12-05', send, appUrl: 'https://app.example/', secret: 's' });
  assert.strictEqual(outbox.length, 1);
  assert.match(outbox[0].headers['List-Unsubscribe'], /^<https:\/\/app\.example\/unsubscribe\?u=1&c=weekly&s=/);
  assert.strictEqual(outbox[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(outbox[0].html, /href="https:\/\/app\.example\/unsubscribe\?u=1&amp;c=weekly/);
  assert.match(outbox[0].text, /Deixar de receber: https:\/\/app\.example\/unsubscribe/);
  db.prepare('DELETE FROM email_log').run();
  db.prepare("INSERT INTO notification_settings (user_id, channel, enabled) VALUES (1, 'weekly', 0)").run();
  const c = await sendWeekly(db, { today: '2026-12-05', send, appUrl: 'https://app.example/', secret: 's' });
  assert.strictEqual(c.opted_out, 1);
  assert.strictEqual(outbox.length, 1);
});
