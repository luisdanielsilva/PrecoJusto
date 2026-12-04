const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const H = { headers: { 'Tailscale-User-Login': 'ana@example.com' } };
const setup = (t) => startApp(t, { users: [{ name: 'Ana', login: 'ana@example.com' }] });

test('the same code posted twice gives one row: 201 then 200', async (t) => {
  const { db, post } = await setup(t);
  const a = await post('/api/scan', { code: '5000112637922' }, H);
  assert.strictEqual(a.status, 201);
  assert.strictEqual((await a.json()).product.ean, '5000112637922');
  const b = await post('/api/scan', { code: '5000112637922' }, H);
  assert.strictEqual(b.status, 200);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM products').pluck().get(), 1);
});

test('20 parallel posts of the same new code still give one row and one created event', async (t) => {
  const { db, post } = await setup(t);
  const statuses = await Promise.all(Array.from({ length: 20 }, () => post('/api/scan', { code: '96385074' }, H).then((r) => r.status)));
  assert.strictEqual(statuses.filter((s) => s === 201).length, 1);
  assert.strictEqual(statuses.filter((s) => s === 200).length, 19);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM products').pluck().get(), 1);
});

test('a UPC-A scan is stored in its EAN-13 form', async (t) => {
  const { post } = await setup(t);
  const body = await (await post('/api/scan', { code: '036000291452' }, H)).json();
  assert.strictEqual(body.product.ean, '0036000291452');
  assert.strictEqual(body.format, 'UPC-A');
});

test('an invalid code gives 400 with the reason and creates nothing', async (t) => {
  const { db, post } = await setup(t);
  const res = await post('/api/scan', { code: '5601234567890' }, H);
  assert.strictEqual(res.status, 400);
  assert.strictEqual((await res.json()).error, 'bad_check_digit');
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM products').pluck().get(), 0);
});

test('GET of an unknown EAN is 404 and creates nothing', async (t) => {
  const { db, get } = await setup(t);
  assert.strictEqual((await get('/api/product/5000112637922', H)).status, 404);
  assert.strictEqual(db.prepare('SELECT COUNT(*) FROM products').pluck().get(), 0);
});

test('both routes need a known user', async (t) => {
  const { post, get } = await setup(t);
  assert.strictEqual((await post('/api/scan', { code: '5000112637922' })).status, 401);
  assert.strictEqual((await get('/api/product/5000112637922')).status, 401);
});
