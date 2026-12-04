const { test } = require('node:test');
const assert = require('node:assert');

test('distance and nearest store within 200 m', async () => {
  const { distanceMeters, nearestStore } = await import('../public/js/geo.mjs');
  const braga = { lat: 41.5503, lon: -8.4200 };
  assert.ok(Math.abs(distanceMeters(braga, { lat: 41.5503 + 0.0009, lon: -8.42 }) - 100) < 1, '0.0009° latitude ≈ 100 m');
  const stores = [
    { id: 'a', lat: 41.5503 + 0.0015, lon: -8.42 }, // ≈ 167 m
    { id: 'b', lat: 41.5503 + 0.0009, lon: -8.42 }, // ≈ 100 m
    { id: 'c', lat: 41.5503 + 0.0030, lon: -8.42 }, // ≈ 334 m
    { id: 'd', lat: null, lon: null },
  ];
  assert.strictEqual(nearestStore(stores, braga).store.id, 'b');
  assert.strictEqual(nearestStore(stores.filter((s) => s.id === 'c'), braga), null, 'more than 200 m away: none');
  assert.strictEqual(nearestStore([], braga), null);
});
