// Applies a validated matcher output to the database. Claude never writes anything itself.
const { validateOutput } = require('./schema');
const { sameSize, isMultipack } = require('../size');
const { todayLisbon } = require('../../public/js/format.mjs');

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const sameEan = (a, b) => String(a).padStart(14, '0') === String(b).padStart(14, '0');

// → { applied: [...], rejected: [...] }. Rejected results leave the link pending with last_error set.
function applyMatcherOutput(db, out, { day = todayLisbon() } = {}) {
  const v = validateOutput(out);
  if (!v.ok) {
    if (out && /^\d{8}$|^\d{13}$/.test(String(out.ean))) {
      db.prepare("UPDATE chain_links SET last_error = ?, last_check = ? WHERE ean = ? AND status = 'pending'")
        .run(`invalid matcher output: ${v.errors.join('; ')}`.slice(0, 500), now(), out.ean);
    }
    return { applied: [], rejected: v.errors.map((e) => ({ error: e })) };
  }
  const product = db.prepare('SELECT * FROM products WHERE ean = ?').get(out.ean);
  if (!product) return { applied: [], rejected: [{ error: `unknown product ${out.ean}` }] };

  const applied = [];
  const rejected = [];
  const reject = (r, error) => {
    rejected.push({ chain: r.chain, error });
    db.prepare('UPDATE chain_links SET last_error = ?, last_check = ? WHERE ean = ? AND chain = ?').run(error, now(), out.ean, r.chain);
  };

  db.transaction(() => {
    for (const r of out.results) {
      const link = db.prepare('SELECT * FROM chain_links WHERE ean = ? AND chain = ?').get(out.ean, r.chain);
      if (!link) { reject(r, `no ${r.chain} link for this product`); continue; }
      if (r.status === 'not_found') {
        db.prepare("UPDATE chain_links SET status = 'not_found', note = ?, last_error = NULL, last_check = ?, updated_at = ? WHERE ean = ? AND chain = ?")
          .run(r.reason, now(), now(), out.ean, r.chain);
        applied.push({ chain: r.chain, status: 'not_found' });
        continue;
      }
      // A product someone already marked as wrong for this barcode is never accepted again.
      if (db.prepare('SELECT 1 FROM link_rejections WHERE ean = ? AND chain = ? AND pid = ?').get(out.ean, r.chain, String(r.pid))) {
        reject(r, `pid ${r.pid} was rejected by a person before`);
        continue;
      }
      // Continente lists the EAN: only an exact EAN match is accepted.
      if (r.chain === 'Continente' && (!r.ean_listed || !sameEan(r.ean_listed, out.ean))) {
        reject(r, `Continente match rejected: listed EAN ${r.ean_listed || 'missing'} is not ${out.ean}`);
        continue;
      }
      // Chains without a listed EAN: the size must agree, and never a multipack for a single item (or the reverse).
      if (r.chain !== 'Continente') {
        const ours = product.quantity;
        const theirs = r.size || r.name;
        if (sameSize(ours, r.size) === false) { reject(r, `size differs: ours ${ours}, ${r.chain} ${r.size}`); continue; }
        if (isMultipack(theirs) !== isMultipack(ours || product.name)) {
          reject(r, `multipack mismatch: ours "${ours || product.name}", ${r.chain} "${theirs}"`);
          continue;
        }
      }
      db.prepare(`UPDATE chain_links SET status = 'matched', pid = ?, url = ?, name = ?, size = ?, note = ?,
        fail_count = 0, last_error = NULL, last_check = ?, updated_at = ? WHERE ean = ? AND chain = ?`)
        .run(r.pid, r.url, r.name, r.size || null, r.reason, now(), now(), out.ean, r.chain);
      db.prepare(`INSERT INTO online_prices (ean, chain, day, price_cents, source) VALUES (?, ?, ?, ?, 'matcher')
        ON CONFLICT (ean, chain, day) DO UPDATE SET price_cents = excluded.price_cents, source = excluded.source`)
        .run(out.ean, r.chain, day, r.price_cents);
      applied.push({ chain: r.chain, status: 'matched', pid: r.pid });
    }
  })();
  return { applied, rejected };
}

module.exports = { applyMatcherOutput };
