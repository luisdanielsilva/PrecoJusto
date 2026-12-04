// Fills stores.outline: a way's own shape; for a store mapped as a point, the building that contains it
// (one Overpass request for all of them); otherwise a 50 m circle around the point.
const { fetchOverpass } = require('./stores');
const { pointInRing } = require('./geo-shapes');

const ringOf = (el) => (el.geometry || []).map((g) => [g.lon, g.lat]);

function outlinesQuery(nodeIds, wayIds) {
  const nodes = nodeIds.length ? `node(id:${nodeIds.join(',')})->.n;way(around.n:25)[building];out geom;` : '';
  const ways = wayIds.length ? `way(id:${wayIds.join(',')});out geom;` : '';
  return `[out:json][timeout:60];${ways}${nodes}`;
}

// Pure: decide each store's outline from an Overpass answer.
function outlinesFrom(stores, json) {
  const ways = new Map();
  const buildings = [];
  for (const el of json.elements || []) {
    if (el.type !== 'way' || !el.geometry) continue;
    const ring = ringOf(el);
    ways.set(`way/${el.id}`, ring);
    if (el.tags && el.tags.building) buildings.push(ring);
  }
  return stores.map((s) => {
    if (s.id.startsWith('way/') && ways.get(s.id)?.length >= 3) return { id: s.id, outline: { type: 'polygon', ring: ways.get(s.id), source: 'osm-way' } };
    const p = [s.lon, s.lat];
    const b = buildings.find((ring) => ring.length >= 3 && pointInRing(p, ring));
    if (b) return { id: s.id, outline: { type: 'polygon', ring: b, source: 'osm-building' } };
    return { id: s.id, outline: { type: 'circle', center: p, radius_m: 50, source: 'fallback' } };
  });
}

async function loadOutlines(db, { fetchJson = (q) => fetchOverpass({ query: q }) } = {}) {
  const stores = db.prepare('SELECT id, lat, lon FROM stores WHERE closed = 0').all();
  const nodeIds = stores.filter((s) => s.id.startsWith('node/')).map((s) => s.id.slice(5));
  const wayIds = stores.filter((s) => s.id.startsWith('way/')).map((s) => s.id.slice(4));
  const json = await fetchJson(outlinesQuery(nodeIds, wayIds));
  const result = outlinesFrom(stores, json);
  const upd = db.prepare('UPDATE stores SET outline = ? WHERE id = ?');
  db.transaction(() => { for (const r of result) upd.run(JSON.stringify(r.outline), r.id); })();
  const by = (src) => result.filter((r) => r.outline.source === src).length;
  return { stores: result.length, way: by('osm-way'), building: by('osm-building'), fallback: by('fallback') };
}

module.exports = { outlinesFrom, outlinesQuery, loadOutlines };
