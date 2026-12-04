// Purchases waiting to be sent, kept on the phone (IndexedDB). A price is written here BEFORE it's sent,
// so a price typed without signal is never lost.
const DB_NAME = 'precos';
const STORE = 'outbox';

let idbFactory = globalThis.indexedDB;
export function useIndexedDB(factory) { idbFactory = factory; dbPromise = null; }

let dbPromise = null;
function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = idbFactory.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'client_id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const changed = () => { for (const fn of listeners) { try { fn(); } catch { /* ignore */ } } };

export async function add(item) {
  const row = { ...item, queued_at: item.queued_at || new Date().toISOString(), error: null };
  await tx('readwrite', (s) => s.put(row));
  changed();
  return row;
}

export async function list() {
  const rows = await tx('readonly', (s) => s.getAll());
  return rows.sort((a, b) => a.queued_at.localeCompare(b.queued_at));
}

export async function get(clientId) { return tx('readonly', (s) => s.get(clientId)); }

export async function remove(clientId) {
  await tx('readwrite', (s) => s.delete(clientId));
  changed();
}

export async function markError(clientId, message) {
  const row = await get(clientId);
  if (!row) return;
  await tx('readwrite', (s) => s.put({ ...row, error: message }));
  changed();
}

export async function count() { return tx('readonly', (s) => s.count()); }
