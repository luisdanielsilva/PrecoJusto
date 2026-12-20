// "Where am I shopping?": the store the app assumes for every price until you really move away.
// A fresh position is read when the app opens (or comes back after a while); the store found there, or the one you
// pick by hand, sticks while you stay within MOVED_M of where it was set and the store itself is still within NEAR_M
// of you (owner, 2026-12-20: a Lidl 580 m from an Aldi got the Aldi's prices, because the Aldi was set halfway
// between them). Nothing about the position leaves the phone.
import { distanceMeters, nearestStore, positionIfAllowed } from './geo.mjs';

export const NEAR_M = 200;     // a store this close is the one you're in
export const MOVED_M = 300;    // further than this from where the store was set: you've moved on
export const PRECISE_M = 100;  // a fix vaguer than this (iPhone "approximate location") can't tell shops apart
export const HERE_HOURS = 3;   // a shopping trip; after that the store is worked out again

const KEY = 'pj_here';
const HOUR = 3600 * 1000;

// {store_id (null = no known store there), lat, lon, at} or null.
export function loadHere(now = Date.now()) {
  try {
    const h = JSON.parse(localStorage.getItem(KEY));
    return h && now - h.at < HERE_HOURS * HOUR ? h : null;
  } catch { return null; }
}
export function saveHere(h) { try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* private mode */ } }

// Decide the store from what is known: the current store (`here`), a position (maybe none), and the store list.
// → { store_id, source, here, distance?, inside }. `inside`: a precise fix within NEAR_M of the store itself, so a
// price saved now was saved in the shop (being near where the store was set is not enough).
//   source: 'kept'      same place as before: the same store (even if another one looks a few metres closer)
//           'gps'       a new place: the nearest store within NEAR_M
//           'none'      a new place with no known store nearby: nothing pre-selected (never an old store)
//           'imprecise' the phone only gave an approximate position, and there's no current store to keep
//           'unknown'   no position and no current store
export function decideStore({ here, pos, stores, now = Date.now() }) {
  const decision = decide({ here, pos, stores, now });
  const precise = pos && (pos.accuracy == null || pos.accuracy <= PRECISE_M);
  const s = decision.store_id && stores.find((x) => x.id === decision.store_id);
  decision.inside = Boolean(precise && s && s.lat != null && s.lon != null && distanceMeters(pos, s) <= NEAR_M);
  return decision;
}

function decide({ here, pos, stores, now }) {
  const precise = pos && (pos.accuracy == null || pos.accuracy <= PRECISE_M);
  if (!precise) {
    if (here) return { store_id: here.store_id, source: 'kept', here: { ...here, at: now } };
    return { store_id: null, source: pos ? 'imprecise' : 'unknown', here: null };
  }
  const near = nearestStore(stores, pos, NEAR_M);
  // The current store, unless it is now out of reach (further than NEAR_M) while another store is within reach.
  const keep = (h) => {
    const s = h.store_id && stores.find((x) => x.id === h.store_id);
    const far = s && s.lat != null && s.lon != null && distanceMeters(pos, s) > NEAR_M;
    return !(far && near && near.store.id !== h.store_id);
  };
  if (here && here.lat == null && keep(here)) { // picked by hand with no position yet: anchor it here
    return { store_id: here.store_id, source: 'kept', here: { ...here, lat: pos.lat, lon: pos.lon, at: now } };
  }
  if (here && here.lat != null && distanceMeters(pos, here) <= MOVED_M && keep(here)) {
    return { store_id: here.store_id, source: 'kept', here: { ...here, at: now } };
  }
  const next = { store_id: near ? near.store.id : null, lat: pos.lat, lon: pos.lon, at: now };
  return near ? { store_id: near.store.id, source: 'gps', distance: near.distance, here: next } : { store_id: null, source: 'none', here: next };
}

// Picked by hand: that store is the current one, anchored where you are now (or where the last one was set).
export function chooseHere(storeId, pos, now = Date.now()) {
  const old = loadHere(now);
  const at = pos && (pos.accuracy == null || pos.accuracy <= PRECISE_M) ? pos : old;
  if (!at) { saveHere({ store_id: storeId, lat: null, lon: null, at: now }); return; }
  saveHere({ store_id: storeId, lat: at.lat, lon: at.lon, at: now });
}

// On opening the app (and coming back to it after a while): a FRESH position, never a cached one, so the store
// left over from home or from the last shop isn't assumed. Never shows the iPhone's question by itself.
let lastCheck = 0;
export async function refreshHere(getStores, { minGapMs = 0 } = {}) {
  if (Date.now() - lastCheck < minGapMs) return null;
  lastCheck = Date.now();
  const pos = await positionIfAllowed({ maxAgeMs: 0 });
  if (!pos) return null;
  let stores;
  try { stores = await getStores(); } catch { return null; }
  const d = decideStore({ here: loadHere(), pos, stores });
  if (d.here) saveHere(d.here);
  return d;
}
