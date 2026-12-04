// Pro scanners (#120): 8 cents per first price, with full checks. Only for invited accounts (users.is_pro).
//   1. a label photo from the in-app camera (#79);  2. GPS inside the store's outline (#77), with an allowance for
//   indoor GPS error;  3. the photo taken within 5 minutes of the GPS fix.  A pro scanner outside the store earns nothing.
// (Pro scanners send their position for this check only; it's stored with the price for the audit, never shown.)
const { insideOutline } = require('./geo-shapes');

const INDOOR_MARGIN_M = 40;
const MAX_GAP_MS = 5 * 60 * 1000;

function proCheck(db, purchase) {
  const p = purchase;
  if (p.proof !== 'label_photo' || !p.photo_path) return 'no in-app label photo';
  if (p.gps_lat == null || p.gps_lon == null || !p.gps_at) return 'no GPS fix';
  if (!p.photo_at || Math.abs(Date.parse(p.photo_at) - Date.parse(p.gps_at)) > MAX_GAP_MS) return 'photo time and GPS time more than 5 minutes apart';
  const store = db.prepare('SELECT outline, lat, lon FROM stores WHERE id = ?').get(p.store_id);
  const outline = store && store.outline ? JSON.parse(store.outline) : store && { type: 'circle', center: [store.lon, store.lat], radius_m: 50 };
  if (!outline || !insideOutline(outline, [p.gps_lon, p.gps_lat], INDOOR_MARGIN_M)) return 'GPS not inside the store';
  return 'ok';
}

module.exports = { proCheck, INDOOR_MARGIN_M };
