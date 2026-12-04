// The only thing the matcher (Claude) may produce. Anything else is rejected and the link stays pending.
//
// { "ean": "5601234567892",
//   "results": [
//     { "chain": "Pingo Doce", "status": "matched", "pid": "1008369", "url": "https://www.pingodoce.pt/…-1008369.html",
//       "name": "Gasosa Zero", "size": "1,5 L", "ean_listed": null, "price_cents": 55, "reason": "same brand, variant and size" },
//     { "chain": "Continente", "status": "not_found", "reason": "no product with this EAN" } ] }

const CHAIN_HOSTS = {
  Continente: ['continente.pt'],
  'Pingo Doce': ['pingodoce.pt'],
};

const isStr = (v, max = 500) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

function hostAllowed(url, chain) {
  let host;
  try { host = new URL(url).hostname; } catch { return false; }
  if (!/^https:$/.test(new URL(url).protocol)) return false;
  return (CHAIN_HOSTS[chain] || []).some((h) => host === h || host.endsWith(`.${h}`));
}

// → { ok: true, value } | { ok: false, errors: [...] } (structure only; database rules are in the writer)
function validateOutput(out) {
  const errors = [];
  if (!out || typeof out !== 'object' || Array.isArray(out)) return { ok: false, errors: ['output is not an object'] };
  if (!/^\d{8}$|^\d{13}$/.test(String(out.ean))) errors.push('ean must be 8 or 13 digits');
  if (!Array.isArray(out.results) || out.results.length === 0) errors.push('results must be a non-empty array');
  for (const [i, r] of (Array.isArray(out.results) ? out.results : []).entries()) {
    const at = `results[${i}]`;
    if (!r || typeof r !== 'object') { errors.push(`${at} is not an object`); continue; }
    if (!CHAIN_HOSTS[r.chain]) errors.push(`${at}.chain unknown: ${r.chain}`);
    if (!isStr(r.reason, 300)) errors.push(`${at}.reason is required`);
    if (r.status === 'not_found') continue;
    if (r.status !== 'matched') { errors.push(`${at}.status must be matched or not_found`); continue; }
    if (!isStr(r.pid, 60)) errors.push(`${at}.pid is required`);
    if (!isStr(r.url, 500) || !hostAllowed(r.url, r.chain)) errors.push(`${at}.url must be an https page of ${r.chain}`);
    if (!isStr(r.name, 200)) errors.push(`${at}.name is required`);
    if (r.size !== null && r.size !== undefined && !isStr(r.size, 40)) errors.push(`${at}.size must be text or null`);
    if (r.ean_listed !== null && r.ean_listed !== undefined && !/^\d{8,14}$/.test(String(r.ean_listed))) errors.push(`${at}.ean_listed must be digits or null`);
    if (!Number.isInteger(r.price_cents) || r.price_cents < 1 || r.price_cents > 50000) errors.push(`${at}.price_cents must be 1–50000`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

module.exports = { validateOutput, hostAllowed, CHAIN_HOSTS };
