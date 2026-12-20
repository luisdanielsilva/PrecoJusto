// The store the app assumes while you shop (public/js/here.mjs).
const { test } = require('node:test');
const assert = require('node:assert');

const here = () => import('../public/js/here.mjs');
// Two shops 60 m apart (like Continente and Celeiro on Avenida do Cávado), one 3 km away, and home 15 m from a shop.
const CONT = { id: 'cont', lat: 41.5794535, lon: -8.4292515 };
const CEL = { id: 'cel', lat: 41.5792113, lon: -8.4286863 };
const FAR = { id: 'far', lat: 41.5520, lon: -8.4200 };
const stores = [CONT, CEL, FAR];
const at = (s, dLat = 0) => ({ lat: s.lat + dLat, lon: s.lon, accuracy: 10 });

test('a new place: the nearest store; then it sticks while you stay, even if GPS wobbles towards the shop next door', async () => {
  const { decideStore } = await here();
  const first = decideStore({ here: null, pos: at(CONT), stores, now: 1000 });
  assert.strictEqual(first.source, 'gps');
  assert.strictEqual(first.store_id, 'cont');
  const wobble = decideStore({ here: first.here, pos: at(CEL), stores, now: 2000 });
  assert.strictEqual(wobble.source, 'kept');
  assert.strictEqual(wobble.store_id, 'cont');
});

test('really moving away picks the store at the new place, or none: never the old one', async () => {
  const { decideStore } = await here();
  const home = decideStore({ here: null, pos: at(CONT), stores, now: 1000 }).here;
  const moved = decideStore({ here: home, pos: at(FAR), stores, now: 2000 });
  assert.strictEqual(moved.source, 'gps');
  assert.strictEqual(moved.store_id, 'far');
  const nowhere = decideStore({ here: home, pos: at(FAR, 0.01), stores, now: 3000 }); // a shop we don't know
  assert.strictEqual(nowhere.source, 'none');
  assert.strictEqual(nowhere.store_id, null);
});

test('an approximate position keeps the current store and never picks one by itself', async () => {
  const { decideStore } = await here();
  const vague = { ...at(CONT), accuracy: 1500 };
  assert.strictEqual(decideStore({ here: null, pos: vague, stores }).source, 'imprecise');
  const h = { store_id: 'far', lat: FAR.lat, lon: FAR.lon, at: 0 };
  assert.strictEqual(decideStore({ here: h, pos: vague, stores, now: 1 }).store_id, 'far');
  assert.strictEqual(decideStore({ here: null, pos: null, stores }).source, 'unknown');
});

test('a store picked by hand with no position is anchored at the first fix, then sticks', async () => {
  const { decideStore } = await here();
  const picked = { store_id: 'cel', lat: null, lon: null, at: 0 };
  const d = decideStore({ here: picked, pos: at(CONT), stores, now: 1 });
  assert.strictEqual(d.store_id, 'cel');
  assert.strictEqual(d.here.lat, CONT.lat);
});

test('the current store is forgotten after a shopping trip (3 hours)', async (t) => {
  const mem = new Map();
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) }, configurable: true, writable: true });
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete globalThis.localStorage; });
  const { saveHere, loadHere, HERE_HOURS } = await here();
  saveHere({ store_id: 'cont', lat: 1, lon: 1, at: 0 });
  assert.strictEqual(loadHere(1000).store_id, 'cont');
  assert.strictEqual(loadHere(HERE_HOURS * 3600 * 1000 + 1), null);
});

// The 2026-12-18 case: an Aldi and a Lidl 581 m apart (Avenida Dom João II / Avenida Robert Smith, Braga).
const ALDI = { id: 'aldi', lat: 41.5476059, lon: -8.3978738 };
const LIDL = { id: 'lidl', lat: 41.5476059, lon: -8.3978738 + 581 / (111320 * Math.cos((41.5476059 * Math.PI) / 180)) };
const pair = [ALDI, LIDL];
const toward = (m) => ({ lat: ALDI.lat, lon: ALDI.lon + m / (111320 * Math.cos((ALDI.lat * Math.PI) / 180)), accuracy: 10 });

test('the current store is dropped when it is out of reach and another store is within reach, even close to where it was set', async () => {
  const { decideStore } = await here();
  const set = decideStore({ here: null, pos: toward(190), stores: pair, now: 1 }); // the Aldi, found 190 m from it
  assert.strictEqual(set.store_id, 'aldi');
  const atLidl = decideStore({ here: set.here, pos: toward(470), stores: pair, now: 2 }); // 280 m on: within MOVED_M
  assert.strictEqual(atLidl.source, 'gps');
  assert.strictEqual(atLidl.store_id, 'lidl');
  assert.strictEqual(atLidl.inside, true);
});

test('a store picked by hand is dropped the same way once you are at another store', async () => {
  const { decideStore } = await here();
  const d = decideStore({ here: { store_id: 'aldi', lat: null, lon: null, at: 0 }, pos: toward(560), stores: pair, now: 1 });
  assert.strictEqual(d.store_id, 'lidl');
});

test('out of reach of the current store with no other store near: kept, but a price is not marked as saved inside it', async () => {
  const { decideStore } = await here();
  const set = decideStore({ here: null, pos: toward(0), stores: pair, now: 1 });
  assert.strictEqual(set.inside, true);
  const car = decideStore({ here: set.here, pos: toward(250), stores: pair, now: 2 }); // the car park, between the two
  assert.strictEqual(car.source, 'kept');
  assert.strictEqual(car.store_id, 'aldi');
  assert.strictEqual(car.inside, false);
  const vague = decideStore({ here: set.here, pos: { ...toward(0), accuracy: 500 }, stores: pair, now: 3 });
  assert.strictEqual(vague.store_id, 'aldi');
  assert.strictEqual(vague.inside, false, 'an approximate fix never marks inside');
});
