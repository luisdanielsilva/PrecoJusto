const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { IDBFactory } = require('fake-indexeddb');

let q;
let sync;
let ApiError;
beforeEach(async () => {
  q = await import('../public/js/queue.mjs');
  sync = await import('../public/js/sync.mjs');
  ({ ApiError } = await import('../public/js/api.mjs'));
  q.useIndexedDB(new IDBFactory());
});
const item = (id, extra = {}) => ({ client_id: id, ean: '5000112637922', store_id: 'node/1', price_cents: 105, day: '2026-12-04', ...extra });

test('sends everything in order, scanning each product first, then empties the queue', async () => {
  await q.add(item('a', { queued_at: '1' }));
  await q.add(item('b', { queued_at: '2', ean: '96385074' }));
  const calls = [];
  const r = await sync.syncNow({ post: async (path, body) => { calls.push([path, body.client_id || body.code]); return { purchase: {} }; } });
  assert.deepStrictEqual(r, { sent: 2, failed: 0, waiting: 0, stopped: false });
  assert.deepStrictEqual(calls, [['scan', '5000112637922'], ['purchase', 'a'], ['scan', '96385074'], ['purchase', 'b']]);
});

test('an item is removed only after the server accepted it', async () => {
  await q.add(item('a', { queued_at: '1' }));
  await q.add(item('b', { queued_at: '2' }));
  let n = 0;
  const r = await sync.syncNow({ post: async (path) => {
    if (path === 'purchase' && ++n === 2) throw new TypeError('Failed to fetch'); // network drops mid-way
    return {};
  } });
  assert.strictEqual(r.sent, 1);
  assert.strictEqual(r.stopped, true);
  assert.deepStrictEqual((await q.list()).map((x) => x.client_id), ['b']);
});

test('a server error (5xx) or 401 stops and keeps everything for later', async () => {
  await q.add(item('a'));
  for (const status of [500, 503, 401]) {
    const r = await sync.syncNow({ post: async () => { throw new ApiError(status, {}); } });
    assert.strictEqual(r.stopped, true);
    assert.strictEqual(await q.count(), 1);
    assert.strictEqual((await q.get('a')).error, null);
  }
});

test('a rejected item (400) is kept with its reason and not retried; the rest still goes', async () => {
  await q.add(item('bad', { queued_at: '1' }));
  await q.add(item('good', { queued_at: '2' }));
  const post = async (path, body) => {
    if (path === 'purchase' && body.client_id === 'bad') throw new ApiError(400, { error: 'unknown_store', message: 'Escolhe a loja.' });
    return {};
  };
  const r = await sync.syncNow({ post });
  assert.deepStrictEqual(r, { sent: 1, failed: 1, waiting: 1, stopped: false });
  assert.strictEqual((await q.get('bad')).error, 'Escolhe a loja.');
  let calls = 0;
  await sync.syncNow({ post: async () => { calls += 1; return {}; } });
  assert.strictEqual(calls, 0, 'an item with an error waits for the person');
});

test('two syncs at the same time send each item once', async () => {
  await q.add(item('a'));
  let purchases = 0;
  const post = async (path) => { if (path === 'purchase') purchases += 1; await new Promise((r) => setTimeout(r, 20)); return {}; };
  await Promise.all([sync.syncNow({ post }), sync.syncNow({ post }), sync.syncNow({ post })]);
  assert.strictEqual(purchases, 1);
});

test('"back online" during a hanging attempt is not lost: a second run follows', async () => {
  await q.add(item('a'));
  let online = false;
  let purchases = 0;
  const post = async (path) => {
    if (!online) { await new Promise((r) => setTimeout(r, 30)); throw new TypeError('Failed to fetch'); } // slow failure
    if (path === 'purchase') purchases += 1;
    return {};
  };
  const first = sync.syncNow({ post });         // app opened without signal: hangs, then fails
  await new Promise((r) => setTimeout(r, 5));
  online = true;
  sync.syncNow({ post });                        // the 'online' event fires while it hangs
  const r = await first;
  assert.strictEqual(purchases, 1);
  assert.strictEqual(r.waiting, 0);
});
