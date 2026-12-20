// Open Food Facts: product details by barcode. Data © Open Food Facts contributors, ODbL.
const { version } = require('../package.json');

const FIELDS = 'code,product_name,product_name_pt,generic_name_pt,brands,quantity,categories,categories_tags,image_front_url,image_url,nutriscore_grade';

// Open Food Facts category tags → one broad pt-PT group. OFF lists every ancestor tag, so the first match in this
// order (specific before general) wins: a coffee is "Café", not "Bebidas".
const GROUPS = [
  ['en:coffees', 'Café'], ['en:teas', 'Chá e infusões'], ['en:herbal-teas', 'Chá e infusões'], ['en:infusions', 'Chá e infusões'],
  ['en:milks', 'Leite'], ['en:yogurts', 'Iogurtes'], ['en:cheeses', 'Queijo'], ['en:butters', 'Manteiga'], ['en:eggs', 'Ovos'],
  ['en:olive-oils', 'Azeite'], ['en:vegetable-oils', 'Óleos'], ['en:breads', 'Pão'], ['en:breakfast-cereals', 'Cereais'],
  ['en:pastas', 'Massa'], ['en:rices', 'Arroz'], ['en:legumes', 'Leguminosas'], ['en:flours', 'Farinha'], ['en:sugars', 'Açúcar'],
  ['en:waters', 'Água'], ['en:sodas', 'Refrigerantes'], ['en:juices-and-nectars', 'Sumos'], ['en:fruit-juices', 'Sumos'],
  ['en:beers', 'Cerveja'], ['en:wines', 'Vinho'], ['en:chocolates', 'Chocolate'], ['en:biscuits-and-cakes', 'Bolachas e bolos'],
  ['en:biscuits', 'Bolachas e bolos'], ['en:salty-snacks', 'Aperitivos'], ['en:canned-foods', 'Conservas'], ['en:frozen-foods', 'Congelados'],
  ['en:meats', 'Carne'], ['en:fishes', 'Peixe'], ['en:seafood', 'Peixe'], ['en:fruits', 'Fruta'], ['en:vegetables', 'Legumes'],
  ['en:sauces', 'Molhos'], ['en:condiments', 'Molhos'], ['en:baby-foods', 'Bebé'], ['en:dairies', 'Laticínios'],
  ['en:snacks', 'Snacks'], ['en:beverages', 'Bebidas'],
];
const groupOf = (tags) => {
  const set = new Set(Array.isArray(tags) ? tags : []);
  return (GROUPS.find(([tag]) => set.has(tag)) || [])[1] || null;
};
const USER_AGENT = `PrecoJusto/${version} (https://github.com/luisdanielsilva/PrecoJusto)`;
const RETRY_NOT_FOUND_DAYS = 30;

const { badSize } = require('../public/js/unit-price.mjs');
const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

// OFF product JSON → our columns.
function toFields(p = {}) {
  const categories = clean(p.categories);
  const nutri = clean(p.nutriscore_grade);
  return {
    name: clean(p.product_name_pt) || clean(p.product_name) || clean(p.generic_name_pt),
    brand: clean(p.brands) ? p.brands.split(',')[0].trim() : null,
    quantity: badSize(p.quantity) ? null : clean(p.quantity),
    category: categories ? categories.split(',').map((c) => c.trim()).filter(Boolean).pop() : null,
    category_group: groupOf(p.categories_tags),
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
      brand = COALESCE(brand, @brand), quantity = COALESCE(quantity, @quantity), category = COALESCE(@category, category), category_group = COALESCE(@category_group, category_group),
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

// The broad groups, in order, for anything that picks one (the label reader).
const GROUP_NAMES = [...new Set(GROUPS.map(([, g]) => g))];

module.exports = { fetchProduct, enrichProduct, needsLookup, attachOff, toFields, USER_AGENT, groupOf, GROUP_NAMES };
