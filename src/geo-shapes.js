// Store outlines (GeoJSON-style rings of [lon, lat]) and "is this point inside?" — used by the pro-scanner check (#120).

// Ray casting on a ring of [lon, lat] pairs.
function pointInRing([lon, lat], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function metersBetween(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Shortest distance in metres from a point to a ring's edges (0 on the edge). Local flat-earth projection:
// exact enough at store scale.
function metersToRing(point, ring) {
  const kx = 111320 * Math.cos((point[1] * Math.PI) / 180);
  const ky = 110540;
  const xy = ([lon, lat]) => [(lon - point[0]) * kx, (lat - point[1]) * ky]; // the point itself is (0, 0)
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) { // edge i → i+1, wrapping, so open and closed rings both work
    const [ax, ay] = xy(ring[i]);
    const [bx, by] = xy(ring[(i + 1) % ring.length]);
    const dx = bx - ax;
    const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// A store's outline: {type: 'polygon', ring} or {type: 'circle', center, radius_m}.
// `insideOutline(outline, point, marginM)` allows a margin for indoor GPS error.
function insideOutline(outline, point, marginM = 0) {
  if (!outline) return false;
  if (outline.type === 'circle') return metersBetween(outline.center, point) <= outline.radius_m + marginM;
  if (pointInRing(point, outline.ring)) return true;
  return marginM > 0 && metersToRing(point, outline.ring) <= marginM;
}

module.exports = { pointInRing, insideOutline, metersBetween, metersToRing };
