// Price per kg, litre or unit, worked out from the product's size text ("400 g (2 x 200 g)", "1,75L", "6 pack",
// "33cl") and, when the size says nothing, from its name ("Coca-Cola Pack 2", "Sidra 33cl", "Nicola 10 CAPS").
// Used by the phone and the tests. Guesses nothing it can't read: no size → no unit price.
import { formatPrice } from './format.mjs';

const UNITS = {
  mg: ['kg', 1e-6], g: ['kg', 1e-3], gr: ['kg', 1e-3], grs: ['kg', 1e-3], kg: ['kg', 1], kgs: ['kg', 1], quilo: ['kg', 1], quilos: ['kg', 1],
  ml: ['l', 1e-3], cl: ['l', 1e-2], dl: ['l', 1e-1], l: ['l', 1], lt: ['l', 1], lts: ['l', 1], litro: ['l', 1], litros: ['l', 1],
};
const NUM = '(\\d+(?:[.,]\\d+)?)';
const UNIT = '(mg|kg|kgs|gr|grs|g|quilos?|ml|cl|dl|litros?|lts?|l)';
const END = '(?![\\p{L}])';
const num = (s) => Number(s.replace(',', '.'));
// Things sold by the piece: the count is the unit, and a volume next to it is a size (30 L bin bags), not contents.
const PIECES = '(?:unidades?|unid|un|uds?|c[áa]psulas?|caps|saquetas?|rolos?|doses?|ovos?|toalhetes?|pastilhas?)';

function amountIn(text) {
  const t = String(text || '').toLowerCase();
  // "2 x 200 g", "6x33cl", "2 × 1,75 L"
  let m = t.match(new RegExp(`(\\d+)\\s*[x×]\\s*${NUM}\\s*${UNIT}${END}`, 'u'));
  if (m) { const [kind, f] = UNITS[m[3]]; return { kind, amount: Number(m[1]) * num(m[2]) * f, count: Number(m[1]) }; }
  m = t.match(new RegExp(`${NUM}\\s*${UNIT}${END}`, 'u'));
  if (m) { const [kind, f] = UNITS[m[2]]; return { kind, amount: num(m[1]) * f, count: 1 }; }
  return null;
}
function packIn(text) {
  const t = String(text || '').toLowerCase();
  const m = t.match(/(?:pack|embalagem)\s*(?:de\s*)?(\d+)(?![\p{L}\d])/u) || t.match(/(?<![\p{L}\d])(\d+)\s*(?:-\s*)?pack(?![\p{L}])/u);
  return m && Number(m[1]) > 1 ? Number(m[1]) : null;
}
function piecesIn(text) {
  const m = String(text || '').toLowerCase().match(new RegExp(`(?<![\\p{L}\\d])(\\d+)\\s*${PIECES}${END}`, 'u'));
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

// → { kind: 'kg' | 'l' | 'un', amount (kg, litres or pieces), count (units in the pack) } or null.
export function parseQuantity(quantity, name = '') {
  const pieces = piecesIn(quantity) ?? piecesIn(name);
  if (pieces) return { kind: 'un', amount: pieces, count: pieces };
  const a = amountIn(quantity) ?? amountIn(name);
  const pack = packIn(quantity) ?? packIn(name);
  if (a) {
    // "1,75L" in a "Pack 2": the size is per bottle unless it already says "2 x".
    if (pack && a.count === 1) return { kind: a.kind, amount: a.amount * pack, count: pack };
    return a;
  }
  if (pack) return { kind: 'un', amount: pack, count: pack };
  return null;
}

// Cents per kg / litre / unit, or null. Not shown for a single unit sold as "1": that's just the price.
// A size with the letter O where a digit belongs ("O,75", "1O0 g", "0,7O L") is not valid (owner, 2026-12-13): it is
// refused when typed and dropped when it comes from a label read or Open Food Facts. An O inside a word ("10 rolos",
// "12 oz") is fine.
const BAD_O = /[oO](?=[.,]\d)|(?<=\d[.,]?)[oO](?![\p{L}])|(?<![\p{L}])[oO](?=\d)/u;
export function badSize(s) {
  return typeof s === 'string' && BAD_O.test(s);
}

export function unitPrice(priceCents, q) {
  if (!q || !(q.amount > 0) || !Number.isInteger(priceCents)) return null;
  if (q.kind === 'un' && q.amount < 2) return null;
  return { cents: Math.round(priceCents / q.amount), unit: q.kind };
}

const LABEL = { kg: 'kg', l: 'L', un: 'un.' };
export function formatUnitPrice(u) { return u ? `${formatPrice(u.cents)}/${LABEL[u.unit]}` : ''; }

// A price against your earlier ones for the same product: is it the cheapest or dearest you've paid?
// history: [{price_cents, day, store_name}] (earlier purchases, not including this one).
// → { status: 'first' | 'lowest' | 'highest' | 'same_lowest' | 'same_highest' | 'between' | 'same', lowest, highest }
export function compareToHistory(priceCents, history) {
  if (!history || !history.length) return { status: 'first' };
  const lowest = history.reduce((m, p) => (p.price_cents < m.price_cents ? p : m));
  const highest = history.reduce((m, p) => (p.price_cents > m.price_cents ? p : m));
  let status;
  if (lowest.price_cents === highest.price_cents && priceCents === lowest.price_cents) status = 'same';
  else if (priceCents < lowest.price_cents) status = 'lowest';
  else if (priceCents === lowest.price_cents) status = 'same_lowest';
  else if (priceCents > highest.price_cents) status = 'highest';
  else if (priceCents === highest.price_cents) status = 'same_highest';
  else status = 'between';
  return { status, lowest, highest };
}
