const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { IDBFactory } = require('fake-indexeddb');

let q;
beforeEach(async () => {
  q = await import('../public/js/queue.mjs');
  q.useIndexedDB(new IDBFactory()); // a fresh, empty phone storage for every test
});

const item = (id, extra = {}) => ({ client_id: id, ean: '5000112637922', store_id: 'node/1', price_cents: 105, day: '2026-12-04', ...extra });

test('add, list in order, count, remove', async () => {
  await q.add(item('a', { queued_at: '2026-12-04T10:00:00Z' }));
  await q.add(item('b', { queued_at: '2026-12-04T09:00:00Z' }));
  await q.add(item('c', { queued_at: '2026-12-04T11:00:00Z' }));
  assert.strictEqual(await q.count(), 3);
  assert.deepStrictEqual((await q.list()).map((r) => r.client_id), ['b', 'a', 'c']);
  await q.remove('a');
  assert.deepStrictEqual((await q.list()).map((r) => r.client_id), ['b', 'c']);
  assert.strictEqual(await q.count(), 2);
});

test('adding the same client_id twice keeps one item', async () => {
  await q.add(item('a'));
  await q.add(item('a', { price_cents: 200 }));
  const rows = await q.list();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].price_cents, 200);
});

test('markError keeps the item with the reason; listeners hear every change', async () => {
  let changes = 0;
  const off = q.onChange(() => { changes += 1; });
  await q.add(item('a'));
  await q.markError('a', 'Produto desconhecido');
  assert.strictEqual((await q.get('a')).error, 'Produto desconhecido');
  await q.remove('a');
  off();
  await q.add(item('b'));
  assert.strictEqual(changes, 3);
});

test('items survive "closing the app" (a new connection to the same storage)', async () => {
  const phone = new IDBFactory();
  q.useIndexedDB(phone);
  await q.add(item('a'));
  await q.add(item('b'));
  q.useIndexedDB(phone); // forgets the open connection, like a relaunch
  assert.strictEqual(await q.count(), 2);
});
