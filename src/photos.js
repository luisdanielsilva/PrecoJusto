// Label photos: JPEG only, metadata stripped on the server (we don't trust the phone to have done it),
// stored outside the web root, served only to their owner.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PHOTO_DIR = process.env.PHOTO_DIR || path.join(__dirname, '..', 'data', 'photos');
const MAX_BYTES = 8 * 1024 * 1024;
const UNVERIFIED_DAYS = 60;

// Removes every APPn segment except APP0 (JFIF), plus comments: EXIF (camera, GPS, time), XMP, ICC, etc.
// Returns null if this isn't a well-formed JPEG.
function stripJpegMetadata(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xd9) { out.push(buf.subarray(i, i + 2)); return Buffer.concat(out); }
    if (marker === 0xda) { out.push(buf.subarray(i)); return Buffer.concat(out); } // start of scan: image data follows
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    const isAppN = marker >= 0xe1 && marker <= 0xef;
    const isComment = marker === 0xfe;
    if (!isAppN && !isComment) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return null;
}

function savePhoto(buf, { now = Date.now(), dir = PHOTO_DIR } = {}) {
  if (buf.length > MAX_BYTES) return { ok: false, message: 'A foto é demasiado grande (máximo 8 MB).' };
  const clean = stripJpegMetadata(buf);
  if (!clean) return { ok: false, message: 'Só aceitamos fotos tiradas na app (JPEG).' };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
  fs.writeFileSync(path.join(dir, name), clean, { mode: 0o600 });
  return { ok: true, file: name, deleteAfter: new Date(now + UNVERIFIED_DAYS * 86400000).toISOString().replace(/\.\d+Z$/, 'Z') };
}

module.exports = { stripJpegMetadata, savePhoto, PHOTO_DIR, MAX_BYTES, UNVERIFIED_DAYS };
