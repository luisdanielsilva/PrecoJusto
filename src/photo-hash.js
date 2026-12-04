// Perceptual hash of a label photo (#122): the same photo, re-encoded, resized or slightly cropped, gets a hash a few
// bits away; a different photo is far away. dHash: grayscale → 17×16 box average → 256 "is the next pixel brighter" bits.
const jpeg = require('jpeg-js');

const G = 16; // 16×16 = 256 bits
const DUPLICATE_BITS = Number(process.env.PHOTO_DUP_BITS || 40); // ≤ 40 of 256 bits different = the same photo

function grayGrid(img, w, h, inset = 0) {
  const { data } = img;
  const ox = Math.round(img.width * inset); const oy = Math.round(img.height * inset);
  const width = img.width - 2 * ox; const height = img.height - 2 * oy;
  const out = new Float64Array(w * h);
  for (let gy = 0; gy < h; gy++) {
    const y0 = Math.floor((gy * height) / h); const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / h));
    for (let gx = 0; gx < w; gx++) {
      const x0 = Math.floor((gx * width) / w); const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / w));
      let sum = 0; let n = 0;
      // sample every few pixels: plenty for a 9×8 grid, and fast on a 12-megapixel photo
      const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 12));
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = ((y + oy) * img.width + x + ox) * 4;
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; n++;
        }
      }
      out[gy * w + gx] = sum / n;
    }
  }
  return out;
}

// Hashes of the whole photo and of centre crops (4, 8, 12 and 16 % off each side), so a cropped copy still meets its original.
const INSETS = [0, 0.04, 0.08, 0.12, 0.16];

// In-app photos are ≤ 1920 px wide (about 0.4 s to hash); anything over 12 megapixels is not decoded (no hash).
// → "h0,h4,h8,h12,h16" (64 hex characters each), or null if the JPEG can't be decoded.
function photoHash(buf) {
  let img;
  try { img = jpeg.decode(buf, { useTArray: true, maxResolutionInMP: 12, maxMemoryUsageInMB: 256 }); } catch { return null; }
  if (!img || img.width < 16 || img.height < 16) return null;
  return INSETS.map((inset) => {
    const g = grayGrid(img, G + 1, G, inset);
    let bits = 0n;
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) bits = (bits << 1n) | (g[y * (G + 1) + x + 1] > g[y * (G + 1) + x] ? 1n : 0n);
    return bits.toString(16).padStart(G * G / 4, '0');
  }).join(',');
}

// The smallest distance between a whole photo and the other one's whole photo or centre crops (either way round).
function photoDistance(a, b) {
  const [a0, ...as] = a.split(','); const [b0, ...bs] = b.split(',');
  let best = distance(a0, b0);
  for (const x of as) best = Math.min(best, distance(x, b0));
  for (const y of bs) best = Math.min(best, distance(a0, y));
  return best;
}

function distance(a, b) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`); let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

// The earliest other purchase whose photo is the same as this hash, or null.
function findDuplicate(db, hash, exceptId) {
  if (!hash) return null;
  const rows = db.prepare('SELECT id, photo_hash FROM purchases WHERE photo_hash IS NOT NULL AND id != ? ORDER BY id').all(exceptId);
  const hit = rows.find((r) => photoDistance(r.photo_hash, hash) <= DUPLICATE_BITS);
  return hit ? hit.id : null;
}

module.exports = { photoHash, photoDistance, distance, findDuplicate, DUPLICATE_BITS };
