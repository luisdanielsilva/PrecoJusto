// Location permission on the phone (public/js/geo.mjs): an old "Don't Allow" must not be final.
const { test } = require('node:test');
const assert = require('node:assert');

// A fake phone: what the Permissions API reports, and what getCurrentPosition answers.
function fakePhone(t, { state = 'prompt', answer = 'ok' } = {}) {
  const store = new Map();
  const calls = { position: 0 };
  const nav = {
    permissions: state === null ? undefined : { query: async () => ({ state: phone.state }) },
    geolocation: {
      getCurrentPosition(ok, fail) {
        calls.position++;
        if (phone.answer === 'ok') ok({ coords: { latitude: 41.55, longitude: -8.42, accuracy: 12 } });
        else fail({ code: phone.answer === 'deny' ? 1 : 3 });
      },
    },
  };
  const phone = { state, answer, calls, store };
  const saved = { navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    configurable: true, writable: true,
  });
  t.after(() => {
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  });
  return phone;
}

const geo = () => import('../public/js/geo.mjs');

test('"Don\'t Allow" is remembered, and the app stops reading the location by itself', async (t) => {
  const { readPosition, locationBlocked } = await geo();
  const phone = fakePhone(t, { answer: 'deny' });
  assert.strictEqual(await readPosition(), null);
  assert.strictEqual(phone.store.get('pj_geo_refused'), '1');
  phone.state = 'prompt'; // Safari often says 'prompt' again later: still no nagging
  assert.strictEqual(await locationBlocked(), true);
  phone.state = 'denied';
  assert.strictEqual(await locationBlocked(), true);
});

test('turned back on in the iPhone\'s Settings: the old refusal is forgotten', async (t) => {
  const { locationBlocked, positionIfAllowed, markExplained } = await geo();
  const phone = fakePhone(t, { state: 'granted' });
  phone.store.set('pj_geo_refused', '1');
  markExplained();
  assert.strictEqual(await locationBlocked(), false);
  assert.strictEqual(phone.store.has('pj_geo_refused'), false);
  assert.deepStrictEqual(await positionIfAllowed(), { lat: 41.55, lon: -8.42, accuracy: 12 });
});

test('the "Usar localização" button asks the phone again even after a refusal', async (t) => {
  const { forgetRefusal, readPosition, locationBlocked } = await geo();
  const phone = fakePhone(t, { state: 'prompt' });
  phone.store.set('pj_geo_refused', '1');
  assert.strictEqual(await locationBlocked(), true);
  forgetRefusal();
  assert.deepStrictEqual(await readPosition(), { lat: 41.55, lon: -8.42, accuracy: 12 });
  assert.strictEqual(phone.store.has('pj_geo_refused'), false, 'allowed this time: nothing remembered');
  phone.answer = 'timeout';
  assert.strictEqual(await readPosition(), null);
  assert.strictEqual(phone.store.has('pj_geo_refused'), false, 'no fix is not a refusal');
});

test('the near-store banner never makes the iPhone ask', async (t) => {
  const { positionIfAllowed, markExplained } = await geo();
  const phone = fakePhone(t, { state: 'prompt' });
  assert.strictEqual(await positionIfAllowed(), null, 'explanation never shown');
  markExplained();
  assert.strictEqual(await positionIfAllowed(), null, 'phone would ask');
  assert.strictEqual(phone.calls.position, 0);
});

test('older Safari with no Permissions API: falls back to the remembered refusal', async (t) => {
  const { locationBlocked } = await geo();
  const phone = fakePhone(t, { state: null });
  assert.strictEqual(await locationBlocked(), false);
  phone.store.set('pj_geo_refused', '1');
  assert.strictEqual(await locationBlocked(), true);
});
