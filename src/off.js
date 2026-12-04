// Open Food Facts: product details by barcode. Data © Open Food Facts contributors, ODbL.
const { version } = require('../package.json');

const FIELDS = 'code,product_name,product_name_pt,generic_name_pt,brands,quantity,categories,image_front_url,image_url,nutriscore_grade';
const USER_AGENT = `PrecoJusto/${version} (https://github.com/luisdanielsilva/PrecoJusto)`;
const RETRY_NOT_FOUND_DAYS = 30;

const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

// OFF product JSON → our columns.
function toFields(p = {}) {
  const categories = clean(p.categories);
  const nutri = clean(p.nutriscore_grade);
  return {
    name: clean(p.product_name_pt) || clean(p.product_name) || clean(p.generic_name_pt),
    brand: clean(p.brands) ? p.brands.split(',')[0].trim() : null,
    quantity: clean(p.quantity),
    category: categories ? categories.split(',').map((c) => c.trim()).filter(Boolean).pop() : null,
    image_url: clean(p.image_front_url) || clean(p.image_url),
    nutriscore: nutri && /^[a-e]$/i.test(nutri) ? nutri.toUpperCase() : null,
  };
}

// → {status: 'found', fields} | {status: 'not_found'}; throws on timeout or network error.
async function fetchProduct(ean, { fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  const res = await fetchImpl(`https://world.openfoodfacts.org/api/v2/product/${ean}.json?fields=${FIELDS}`, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404) return { status: 'not_found' };
  if (!res.ok) throw new Error(`Open Food Facts HTTP ${res.status}`);
  const json = await res.json();
  if (json.status !== 1 || !json.product) return { status: 'not_found' };
  return { status: 'found', fields: toFields(json.product) };
}

// Does this product need (another) Open Food Facts lookup?
function needsLookup(product, now = Date.now()) {
  if (product.off_status === 'unknown') return true;
  if (product.off_status === 'not_found' && product.off_checked_at) {
    return now - Date.parse(product.off_checked_at) > RETRY_NOT_FOUND_DAYS * 24 * 3600 * 1000;
  }
  return false;
}

// Looks the product up and stores what was found. A name the user typed is never overwritten.
async function enrichProduct(db, ean, opts) {
  let result;
  try {
    result = await fetchProduct(ean, opts);
  } catch (err) {
    return { status: 'error', error: err.message }; // stays 'unknown'; retried on the next scan
  }
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  if (result.status === 'not_found') {
    db.prepare("UPDATE products SET off_status = 'not_found', off_checked_at = ? WHERE ean = ?").run(now, ean);
    return result;
  }
  const f = result.fields;
  db.prepare(`
    UPDATE products SET
      name = CASE WHEN name_source = 'user' THEN name ELSE COALESCE(@name, name) END,
      name_source = CASE WHEN name_source = 'user' THEN 'user' WHEN @name IS NOT NULL THEN 'off' ELSE name_source END,
      brand = COALESCE(brand, @brand), quantity = COALESCE(quantity, @quantity), category = COALESCE(@category, category),
      image_url = COALESCE(@image_url, image_url), nutriscore = COALESCE(@nutriscore, nutriscore),
      off_status = 'found', off_checked_at = @now
    WHERE ean = @ean`).run({ ...f, now, ean });
  return result;
}

// Wires lookups to scans: runs in the background, never more than one lookup per barcode at a time.
function attachOff(events, db, opts) {
  const running = new Set();
  events.on('product:lookup', (ean) => {
    if (running.has(ean)) return;
    running.add(ean);
    enrichProduct(db, ean, opts)
      .then((r) => events.emit('product:off-done', ean, r))
      .finally(() => running.delete(ean));
  });
}

module.exports = { fetchProduct, enrichProduct, needsLookup, attachOff, toFields, USER_AGENT };
