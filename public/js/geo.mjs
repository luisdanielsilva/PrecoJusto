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
const REFUSED = 'pj_geo_refused'; // the person said no: don't ask again unless they tap the button

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export function locationExplained() { return get(ASKED) === '1'; }
export function markExplained() { set(ASKED, '1'); }

// What the phone says about location for this site: 'granted', 'denied', 'prompt', or null when it can't tell
// (Safari before 16).
export async function permissionState() {
  try {
    if (navigator.permissions) return (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch { /* not supported for geolocation */ }
  return null;
}

// May the app read the location without being asked? Not if the phone says 'denied', nor after an earlier "Don't
// Allow" (Safari often reports 'prompt' then, and asking on every form would nag). But once the phone says 'granted',
// for example after location was turned back on in the iPhone's Settings, the old refusal is forgotten.
export async function locationBlocked() {
  if (!('geolocation' in navigator)) return true;
  const state = await permissionState();
  if (state === 'granted') { forgetRefusal(); return false; }
  return state === 'denied' || get(REFUSED) === '1';
}

// The person tapped "Usar localização": let the phone answer again, whatever it said before.
export function forgetRefusal() { try { localStorage.removeItem(REFUSED); } catch { /* private mode */ } }

// Only when the person already said yes before: never shows the iPhone's question by itself.
export async function positionIfAllowed({ maxAgeMs } = {}) {
  if (!locationExplained() || await locationBlocked()) return null;
  if ((await permissionState()) === 'prompt') return null; // would show the iPhone's question
  return readPosition({ timeoutMs: 8000, maxAgeMs });
}

// → {lat, lon, accuracy} or null (refused, unavailable, or no answer within 10 s). Never throws.
// Callers check locationBlocked() first; a refusal here is remembered for phones that can't tell us later.
// maxAgeMs 0 = a fresh fix only (on opening the app: the phone's last fix may be from home or the last shop).
export function readPosition({ timeoutMs = 10000, maxAgeMs = 60000 } = {}) {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => { if (err && err.code === 1) set(REFUSED, '1'); resolve(null); },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: maxAgeMs ?? 60000 },
    );
  });
}
