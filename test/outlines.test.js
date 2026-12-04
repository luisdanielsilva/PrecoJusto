const { test } = require('node:test');
const assert = require('node:assert');
const { outlinesFrom } = require('../src/outlines');
const { insideOutline, pointInRing } = require('../src/geo-shapes');

const square = (lon, lat, d = 0.0005) => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]];

test('own way shape, enclosing building for a point store, 50 m circle otherwise', () => {
  const stores = [{ id: 'way/1', lat: 41.55, lon: -8.42 }, { id: 'node/2', lat: 41.56, lon: -8.41 }, { id: 'node/3', lat: 41.57, lon: -8.40 }];
  const json = { elements: [
    { type: 'way', id: 1, geometry: square(-8.42, 41.55).map(([lon, lat]) => ({ lon, lat })), tags: { shop: 'supermarket' } },
    { type: 'way', id: 9, geometry: square(-8.41, 41.56).map(([lon, lat]) => ({ lon, lat })), tags: { building: 'retail' } },
  ] };
  const r = Object.fromEntries(outlinesFrom(stores, json).map((x) => [x.id, x.outline]));
  assert.strictEqual(r['way/1'].source, 'osm-way');
  assert.strictEqual(r['node/2'].source, 'osm-building');
  assert.deepStrictEqual([r['node/3'].type, r['node/3'].radius_m], ['circle', 50]);
});

test('inside: polygon, circle, and an allowance for indoor GPS error', () => {
  const poly = { type: 'polygon', ring: square(-8.42, 41.55) };
  assert.strictEqual(pointInRing([-8.42, 41.55], poly.ring), true);
  assert.strictEqual(insideOutline(poly, [-8.42, 41.55]), true);
  const outside = [-8.42, 41.55 + 0.0007]; // ~22 m north of the edge
  assert.strictEqual(insideOutline(poly, outside), false);
  assert.strictEqual(insideOutline(poly, outside, 40), true, 'with a 40 m margin');
  assert.strictEqual(insideOutline(poly, [-8.42, 41.56]), false, '~1 km away');
  const circle = { type: 'circle', center: [-8.42, 41.55], radius_m: 50 };
  assert.strictEqual(insideOutline(circle, [-8.42, 41.5503]), true);
  assert.strictEqual(insideOutline(circle, [-8.42, 41.5510]), false);
});
