// Shelf-label photos read by the AI (Grok or Claude, see ai.js), structured output — #121.
// Each photo gives the price, the barcode and what the label says about the product (name, brand, size, group).
// The price check: a match verifies the price (verifyByLabel); a mismatch or an unreadable label blocks the boost cents
// (see boost.js). The product: what was read, plus the name a person typed, fills only its EMPTY fields (owner,
// 2026-12-09), and only when the barcode on the label is this product's (or can't be read).
const { badSize } = require('../public/js/unit-price.mjs');
const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const { spentThisMonth, recordSpend } = require('./matcher/api');
const { PHOTO_DIR } = require('./photos');
const { aiOn, capUsd: capFromEnv } = require('./ai');
const { GROUP_NAMES } = require('./off');

const PRICE_RULES = `The main selling price is the large price for one unit. Ignore the price per kg/litre, any "antes"/old price, and
loyalty-card, "leve 2" or "a partir de N un" quantity prices unless they are the only price shown.
- vat_included_cents: cash & carry labels (Recheio, Makro) print the price WITHOUT VAT large ("s/IVA") and the price WITH VAT in
  small print ("Preço por UN c/IVA 23% 2,02 €"). If the label shows a price marked c/IVA, com IVA or IVA incluído for one unit,
  return that price in euro cents here (e.g. 202), else null. Read the small print carefully.`;
const PRODUCT_RULES = `- name: the product name as printed on the label, in Portuguese, without the brand and size (e.g. "Leite UHT meio-gordo"), or null;
- brand: the brand as printed, or null;
- quantity: the package size as printed (e.g. "1 L", "500 g", "6 x 33 cl", "10 un"), or null;
- category: the one group from this list the product belongs to, or null if none fits: ${GROUP_NAMES.join(', ')}.
Never guess: anything you cannot read clearly is null. Never guess barcode digits.`;

const LabelSchema = z.object({
  readable: z.boolean(),
  price_cents: z.number().int().nullable(),
  vat_included_cents: z.number().int().nullable(),
  ean: z.string().nullable(),
  name: z.string().nullable(),
  brand: z.string().nullable(),
  quantity: z.string().nullable(),
  category: z.enum(GROUP_NAMES).nullable(),
});
const instructionsFor = (product) => `This is a photo of a price label on a Portuguese supermarket shelf. Return:
- readable: true only if you can clearly read the main selling price of the product;
- price_cents: that price in euro cents (e.g. "1,29 €" → 129), or null;
- ean: the barcode number printed on the label (the digits under the barcode, usually 13 or 8), digits only, or null;
${PRODUCT_RULES}
${PRICE_RULES}${product && product.name ? `
The person who saved this price calls the product: "${String(product.name).replace(/"/g, "'").slice(0, 120)}". Use it to understand
what the product is, but report the label's own words.` : ''}`;
const INSTRUCTIONS = instructionsFor(null);

const capMicro = (capUsd) => Math.round(Number(capUsd) * 1e6);
// Reading is on when an API key and a monthly cap are set. While it is off, label photos are not held back.
const labelReadingOn = aiOn;

const clip = (v, max) => (typeof v === 'string' && v.trim().length >= 2 ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
function readProduct(r) {
  const { normalise } = require('./barcode');
  const code = r && r.ean ? normalise(r.ean) : null; // a misread digit fails the check digit and is dropped
  return {
    ean: code && code.ok ? code.ean : null,
    name: clip(r && r.name, 120),
    brand: clip(r && r.brand, 60),
    quantity: r && badSize(r.quantity) ? null : clip(r && r.quantity, 30),
    category: r && GROUP_NAMES.includes(r.category) ? r.category : null,
  };
}
const okCents = (c) => (Number.isInteger(c) && c > 0 && c <= 50000 ? c : null);
// The price paid: the one marked with VAT when the label shows it (cash & carry), else the main price.
const goodPrice = (r) => (r ? okCents(r.vat_included_cents) ?? okCents(r.price_cents) : null);

// Only empty fields, never what a person typed or Open Food Facts gave. The name stays open to OFF's (name_source NULL).
function describeProduct(db, ean, d) {
  return db.prepare(`UPDATE products SET name = COALESCE(name, @name), brand = COALESCE(brand, @brand),
    quantity = COALESCE(quantity, @quantity), category_group = COALESCE(category_group, @category) WHERE ean = @ean
    AND ((name IS NULL AND @name IS NOT NULL) OR (brand IS NULL AND @brand IS NOT NULL)
      OR (quantity IS NULL AND @quantity IS NOT NULL) OR (category_group IS NULL AND @category IS NOT NULL))`)
    .run({ ean, name: d.name, brand: d.brand, quantity: d.quantity, category: d.category }).changes;
}

async function readLabel(db, id, { client, capUsd = capFromEnv(), dir = PHOTO_DIR, now = new Date() } = {}) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!p || p.proof !== 'label_photo' || !p.photo_path || p.label_check || p.photo_dupe_of) return { ok: false, reason: 'nothing to read' };
  const cap = capMicro(capUsd);
  if (!(cap > 0) || !client) return { ok: false, reason: 'label reading is off' };
  if (spentThisMonth(db, now) >= cap) return { ok: false, reason: 'monthly cap reached' };
  let jpeg;
  try { jpeg = fs.readFileSync(path.join(dir, path.basename(p.photo_path))); } catch { return { ok: false, reason: 'photo missing' }; }
  const product = db.prepare('SELECT name FROM products WHERE ean = ?').get(p.ean);
  const out = await client.readImage({ jpeg, instructions: instructionsFor(product), schema: LabelSchema, name: 'label', maxTokens: 4000 });
  recordSpend(db, out.usage || {}, now, client.price);
  return applyRead(db, p, out.parsed);
}

// What a read says, applied to a price with a label photo: the price check and the product's empty fields.
function applyRead(db, p, r) {
  const { id } = p;
  const read = r && r.readable ? goodPrice(r) : null;
  const d = readProduct(r);
  // A label whose barcode reads as another product never verifies this price, even at the same price (owner's test,
  // 2026-12-09: a Bocage label on a Mundi price).
  const otherProduct = Boolean(d.ean && d.ean !== p.ean);
  const check = read == null ? 'unreadable' : read === p.price_cents && !otherProduct ? 'match' : 'mismatch';
  db.prepare('UPDATE purchases SET label_read_cents = ?, label_check = ? WHERE id = ?').run(read, check, id);
  // ...and says nothing about this product.
  const described = r && !otherProduct ? describeProduct(db, p.ean, d) > 0 : false;
  if (check === 'match') {
    const pool = require('./pool');
    if (p.status === 'pending') pool.verifyByLabel(db, id, read);
    else if (p.status === 'verified') require('./points').awardFor(db, id); // cents held back until the read: award them now
  }
  return { ok: true, check, read_cents: read, typed_cents: p.price_cents, label_ean: d.ean, described };
}

// A shelf-label photo taken INSTEAD of scanning (owner, 2026-12-06): read the barcode digits and the price from it.
// The photo is read and dropped here (it is kept only if the person then saves the price, as the label photo).
const ScanSchema = LabelSchema;
const SCAN_INSTRUCTIONS = `This is a photo of a price label on a Portuguese supermarket shelf. Return:
- ean: the product's barcode number printed on the label (the digits under the barcode, usually 13 or 8 digits), digits only, or null;
- price_cents: the main selling price in euro cents (e.g. "1,29 €" → 129), or null;
${PRODUCT_RULES}
- readable: false if you can read neither the barcode nor the price.
${PRICE_RULES}`;

const sha256 = (buf) => require('node:crypto').createHash('sha256').update(buf).digest('hex');
const KEEP_READ = "-1 day";

async function readLabelImage(db, jpeg, { client, userId = null, capUsd = capFromEnv(), now = new Date() } = {}) {
  const cap = capMicro(capUsd);
  if (!(cap > 0) || !client) return { ok: false, reader: 'off' };
  if (spentThisMonth(db, now) >= cap) return { ok: false, reader: 'cap' };
  const out = await client.readImage({ jpeg, instructions: SCAN_INSTRUCTIONS, schema: ScanSchema, name: 'label', maxTokens: 4000 });
  recordSpend(db, out.usage || {}, now, client.price);
  const r = out.parsed;
  // Kept for this person's price check, when the same photo comes back as the label photo (one read per label).
  if (userId && r) {
    db.prepare("DELETE FROM label_reads WHERE created_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)").run(KEEP_READ);
    db.prepare('INSERT OR REPLACE INTO label_reads (user_id, sha256, result) VALUES (?, ?, ?)').run(userId, sha256(jpeg), JSON.stringify(r));
  }
  const d = readProduct(r);
  return { ok: true, reader: 'on', ean: d.ean, price_cents: goodPrice(r), name: d.name, brand: d.brand, quantity: d.quantity, category: d.category };
}

// A label photo just attached to a price: if "Fotografar etiqueta" already read this very photo (same bytes, same
// person, within a day), that read does the price check now, with no second call. → applyRead's result, or null.
function useEarlierRead(db, purchaseId, jpeg) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(purchaseId);
  if (!p || p.proof !== 'label_photo' || !p.photo_path || p.label_check || p.photo_dupe_of) return null;
  const hash = sha256(jpeg);
  const row = db.prepare(`SELECT result FROM label_reads WHERE user_id = ? AND sha256 = ?
    AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)`).get(p.user_id, hash, KEEP_READ);
  if (!row) return null;
  db.prepare('DELETE FROM label_reads WHERE user_id = ? AND sha256 = ?').run(p.user_id, hash);
  let r = null;
  // A field added since the read was kept counts as not read (null).
  const blank = Object.fromEntries(Object.keys(LabelSchema.shape).map((k) => [k, null]));
  try { r = LabelSchema.parse({ ...blank, ...JSON.parse(row.result) }); } catch { return null; }
  return applyRead(db, p, r);
}

// The job: every label photo not read yet (oldest first), within the monthly cap.
async function readPendingLabels(db, { client, limit = 50, ...opts } = {}) {
  const ids = db.prepare(`SELECT id FROM purchases WHERE proof = 'label_photo' AND photo_path IS NOT NULL AND label_check IS NULL
    AND photo_dupe_of IS NULL
    AND deleted_at IS NULL AND status != 'flagged' ORDER BY id LIMIT ?`).pluck().all(limit);
  const counts = { read: 0, match: 0, mismatch: 0, unreadable: 0, described: 0, skipped: 0 };
  for (const id of ids) {
    const r = await readLabel(db, id, { client, ...opts });
    if (!r.ok) { counts.skipped++; if (/cap|off/.test(r.reason)) break; continue; }
    counts.read++; counts[r.check]++;
    if (r.described) counts.described++;
  }
  return counts;
}

module.exports = { readLabel, readPendingLabels, useEarlierRead, applyRead, labelReadingOn, describeProduct, LabelSchema, INSTRUCTIONS, instructionsFor, readLabelImage };
