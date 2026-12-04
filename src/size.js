// Pack sizes: "330 ml", "0,33 L", "33 cl", "1,5L", "500g", "1 kg", "6 x 1 L", "Pack 4 x 125 g" → { count, value, unit }.
// value is per item, in ml or g. Unknown text → null (the rule then can't be checked automatically).
const UNITS = { ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000], lt: ['ml', 1000], g: ['g', 1], gr: ['g', 1], kg: ['g', 1000] };

function parseSize(text) {
  if (!text) return null;
  const s = String(text).toLowerCase().replace(/,/g, '.').replace(/\s+/g, ' ');
  const multi = /(\d+)\s*(?:x|×)\s*(\d+(?:\.\d+)?)\s*(ml|cl|dl|lt|l|kg|gr|g)\b/.exec(s);
  if (multi) {
    const [unit, f] = UNITS[multi[3]];
    return { count: Number(multi[1]), value: Number(multi[2]) * f, unit };
  }
  const single = /(\d+(?:\.\d+)?)\s*(ml|cl|dl|lt|l|kg|gr|g)\b/.exec(s);
  if (!single) return null;
  const [unit, f] = UNITS[single[2]];
  const pack = /\bpack\s*(?:de\s*)?(\d+)\b|\b(\d+)\s*(?:un|unid|unidades)\b/.exec(s);
  return { count: pack ? Number(pack[1] || pack[2]) : 1, value: Number(single[1]) * f, unit };
}

// Is this text describing a multipack (more than one item)?
function isMultipack(text) {
  const p = parseSize(text);
  if (p) return p.count > 1;
  return /\bpack\s*(?:de\s*)?\d+\b|\b\d+\s*(?:x|×)\s*\d/i.test(String(text || ''));
}

// Same size: same number of items, same unit, and per-item size within 1 %.
function sameSize(a, b) {
  const x = parseSize(a);
  const y = parseSize(b);
  if (!x || !y) return null; // can't tell
  return x.count === y.count && x.unit === y.unit && Math.abs(x.value - y.value) <= Math.max(x.value, y.value) * 0.01;
}

module.exports = { parseSize, sameSize, isMultipack };
