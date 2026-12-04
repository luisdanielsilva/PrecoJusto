// Location: read on the phone, used on the phone. Coordinates are never sent to the server.

// Distance in metres between two points (haversine).
export function distanceMeters(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// The nearest store within `maxMeters`, or null.
export function nearestStore(stores, pos, maxMeters = 200) {
  let best = null;
  for (const s of stores) {
    if (s.lat == null || s.lon == null) continue;
    const d = distanceMeters(pos, s);
    if (d <= maxMeters && (!best || d < best.distance)) best = { store: s, distance: d };
  }
  return best;
}

const ASKED = 'pj_geo_asked';     // the explanation was shown once
const REFUSED = 'pj_geo_refused'; // the person said no: don't ask again

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export function locationRefused() { return get(REFUSED) === '1'; }
export function locationExplained() { return get(ASKED) === '1'; }
export function markExplained() { set(ASKED, '1'); }

// Only when the person already said yes before: never shows the iPhone's question by itself.
export async function positionIfAllowed() {
  if (!('geolocation' in navigator) || locationRefused() || !locationExplained()) return null;
  try {
    if (navigator.permissions && (await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return null;
  } catch { /* Safari before 16: fall through, the person already allowed it once */ }
  return readPosition({ timeoutMs: 8000 });
}

// → {lat, lon, accuracy} or null (refused, unavailable, or no answer within 10 s). Never throws.
export function readPosition({ timeoutMs = 10000 } = {}) {
  if (!('geolocation' in navigator) || locationRefused()) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => { if (err && err.code === 1) set(REFUSED, '1'); resolve(null); },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}
