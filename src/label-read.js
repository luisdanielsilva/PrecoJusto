// Shelf-label photo → price (Claude API vision, structured output) — #121.
// A match verifies the price (verifyByLabel); a mismatch or an unreadable label blocks the boost cents (see boost.js).
const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const { spentThisMonth, recordSpend } = require('./matcher/api');
const { PHOTO_DIR } = require('./photos');

const MODEL = 'claude-opus-5-5';
const LabelSchema = z.object({
  readable: z.boolean(),
  price_cents: z.number().int().nullable(),
});
const INSTRUCTIONS = `This is a photo of a price label on a Portuguese supermarket shelf. Return:
- readable: true only if you can clearly read the main selling price of the product;
- price_cents: that price in euro cents (e.g. "1,29 €" → 129), or null.
The main selling price is the large price for one unit. Ignore the price per kg/litre, any "antes"/old price, and loyalty-card
or "leve 2" multi-buy prices unless they are the only price shown. If unsure, set readable to false.`;

const capMicro = (capUsd) => Math.round(Number(capUsd) * 1e6);
const capFromEnv = () => process.env.CLAUDE_MONTHLY_CAP_USD || process.env.MATCHER_MONTHLY_CAP_USD;
// Reading is on when an API key and a monthly cap are set. While it is off, label photos are not held back.
const labelReadingOn = (env = process.env) => Boolean(env.ANTHROPIC_API_KEY) && capMicro(env.CLAUDE_MONTHLY_CAP_USD || env.MATCHER_MONTHLY_CAP_USD) > 0;

async function readLabel(db, id, { client, capUsd = capFromEnv(), dir = PHOTO_DIR, now = new Date() } = {}) {
  const p = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!p || p.proof !== 'label_photo' || !p.photo_path || p.label_check || p.photo_dupe_of) return { ok: false, reason: 'nothing to read' };
  const cap = capMicro(capUsd);
  if (!(cap > 0)) return { ok: false, reason: 'label reading is off' };
  if (spentThisMonth(db, now) >= cap) return { ok: false, reason: 'monthly cap reached' };
  let jpeg;
  try { jpeg = fs.readFileSync(path.join(dir, path.basename(p.photo_path))); } catch { return { ok: false, reason: 'photo missing' }; }
  const { zodOutputFormat } = require('@anthropic-ai/sdk/helpers/zod');
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: 'low', format: zodOutputFormat(LabelSchema) },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
      { type: 'text', text: INSTRUCTIONS },
    ] }],
  });
  recordSpend(db, response.usage || {}, now);
  const r = response.stop_reason === 'refusal' ? null : response.parsed_output;
  const read = r && r.readable && Number.isInteger(r.price_cents) && r.price_cents > 0 && r.price_cents <= 50000 ? r.price_cents : null;
  const check = read == null ? 'unreadable' : read === p.price_cents ? 'match' : 'mismatch';
  db.prepare('UPDATE purchases SET label_read_cents = ?, label_check = ? WHERE id = ?').run(read, check, id);
  if (check === 'match') {
    const pool = require('./pool');
    if (p.status === 'pending') pool.verifyByLabel(db, id, read);
    else if (p.status === 'verified') require('./points').awardFor(db, id); // cents held back until the read: award them now
  }
  return { ok: true, check, read_cents: read, typed_cents: p.price_cents };
}

// A shelf-label photo taken INSTEAD of scanning (owner, 2026-12-06): read the barcode digits and the price from it.
// The photo is read and dropped here (it is kept only if the person then saves the price, as the label photo).
const ScanSchema = z.object({
  readable: z.boolean(),
  ean: z.string().nullable(),
  price_cents: z.number().int().nullable(),
  name: z.string().nullable(),
  quantity: z.string().nullable(),
});
const SCAN_INSTRUCTIONS = `This is a photo of a price label on a Portuguese supermarket shelf. Return:
- ean: the product's barcode number printed on the label (the digits under the barcode, usually 13 or 8 digits), digits only, or null;
- price_cents: the main selling price in euro cents (e.g. "1,29 €" → 129), or null;
- name: the product name as printed on the label (brand included if shown), or null;
- quantity: the package size as printed (e.g. "1 L", "500 g", "6 x 33 cl", "10 un"), or null;
- readable: false if you can read neither.
The main selling price is the large price for one unit. Ignore the price per kg/litre, any "antes"/old price, and loyalty-card
or "leve 2" multi-buy prices unless they are the only price shown. Never guess digits: if unsure of the barcode, null.`;

async function readLabelImage(db, jpeg, { client, capUsd = capFromEnv(), now = new Date() } = {}) {
  const cap = capMicro(capUsd);
  if (!(cap > 0) || !client) return { ok: false, reader: 'off' };
  if (spentThisMonth(db, now) >= cap) return { ok: false, reader: 'cap' };
  const { zodOutputFormat } = require('@anthropic-ai/sdk/helpers/zod');
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: 'low', format: zodOutputFormat(ScanSchema) },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
      { type: 'text', text: SCAN_INSTRUCTIONS },
    ] }],
  });
  recordSpend(db, response.usage || {}, now);
  const r = response.stop_reason === 'refusal' ? null : response.parsed_output;
  const { normalise } = require('./barcode');
  const code = r && r.ean ? normalise(r.ean) : null; // a misread digit fails the check digit and is dropped
  const price = r && Number.isInteger(r.price_cents) && r.price_cents > 0 && r.price_cents <= 50000 ? r.price_cents : null;
  const text = (v, max) => (r && typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
  return { ok: true, reader: 'on', ean: code && code.ok ? code.ean : null, price_cents: price, name: text(r && r.name, 120), quantity: text(r && r.quantity, 30) };
}

// The job: every label photo not read yet (oldest first), within the monthly cap.
async function readPendingLabels(db, { client, limit = 50, ...opts } = {}) {
  const ids = db.prepare(`SELECT id FROM purchases WHERE proof = 'label_photo' AND photo_path IS NOT NULL AND label_check IS NULL
    AND photo_dupe_of IS NULL
    AND deleted_at IS NULL AND status != 'flagged' ORDER BY id LIMIT ?`).pluck().all(limit);
  const counts = { read: 0, match: 0, mismatch: 0, unreadable: 0, skipped: 0 };
  for (const id of ids) {
    const r = await readLabel(db, id, { client, ...opts });
    if (!r.ok) { counts.skipped++; if (/cap|off/.test(r.reason)) break; continue; }
    counts.read++; counts[r.check]++;
  }
  return counts;
}

module.exports = { readLabel, readPendingLabels, labelReadingOn, LabelSchema, INSTRUCTIONS, MODEL, readLabelImage };
