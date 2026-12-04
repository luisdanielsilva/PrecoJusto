// Sends the purchases waiting on the phone. Safe to run any number of times: the server keeps one row per client_id.
import { api, ApiError } from './api.mjs';
import * as queue from './queue.mjs';

const defaultPost = (path, body) => api(path, { method: 'POST', body });

let running = null;
let again = false;

// → {sent, failed, waiting, stopped}; `stopped` means the network went away, the rest waits for next time.
// A call while a run is going (e.g. "back online" while an earlier attempt still hangs on a dead connection)
// makes it run once more when that one ends, instead of being lost.
export function syncNow({ post = defaultPost } = {}) {
  if (running) { again = true; return running; }
  running = (async () => {
    let result;
    do { again = false; result = await run(post); } while (again);
    return result;
  })().finally(() => { running = null; });
  return running;
}

async function run(post) {
  const result = { sent: 0, failed: 0, waiting: 0, stopped: false };
  for (const item of await queue.list()) {
    if (item.error) { result.failed += 1; continue; } // waits for the person: Corrigir or Apagar
    try {
      // A product scanned offline may not exist on the server yet.
      await post('scan', { code: item.ean });
      const { client_id, ean, store_id, price_cents, day, prefill_accepted, in_store } = item;
      await post('purchase', { client_id, ean, store_id, price_cents, day, prefill_accepted, in_store });
      await queue.remove(item.client_id);
      result.sent += 1;
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 408 && err.status !== 429) {
        await queue.markError(item.client_id, err.message || `Erro ${err.status}`);
        result.failed += 1;
        continue;
      }
      result.stopped = true; // offline, timeout, server error, or not identified yet: try again later
      break;
    }
  }
  result.waiting = await queue.count();
  return result;
}

// Runs when the app opens, when the phone says it's back online, when the app comes back to the foreground,
// and every 20 s while something waits. The 'online' event alone is not reliable (iOS, and the first one after
// a page loaded without signal is often never delivered).
export function startAutoSync({ intervalMs = 20000, onDone = () => {}, onTick = () => {} } = {}) {
  const go = () => syncNow().then(onDone).catch(() => {});
  const onVisible = () => { if (document.visibilityState === 'visible') go(); };
  addEventListener('online', go);
  addEventListener('pageshow', go);
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(async () => {
    onTick();
    if ((await queue.count()) > 0) go();
  }, intervalMs);
  go();
  return () => {
    removeEventListener('online', go);
    removeEventListener('pageshow', go);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(timer);
  };
}
