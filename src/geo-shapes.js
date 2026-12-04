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

// A store's outline: {type: 'polygon', ring} or {type: 'circle', center, radius_m}.
// `insideOutline(outline, point, marginM)` allows a margin for indoor GPS error.
function insideOutline(outline, point, marginM = 0) {
  if (!outline) return false;
  if (outline.type === 'circle') return metersBetween(outline.center, point) <= outline.radius_m + marginM;
  if (pointInRing(point, outline.ring)) return true;
  if (!marginM) return false;
  // within marginM of any vertex or edge midpoint is "close enough" for a building
  return outline.ring.some((p, i) => {
    const q = outline.ring[(i + 1) % outline.ring.length];
    return metersBetween(p, point) <= marginM || metersBetween([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], point) <= marginM;
  });
}

module.exports = { pointInRing, insideOutline, metersBetween };
