// Append-only logs that never fill the disk: at 5 MB a log is rotated (x.log → x.log.1 → … → x.log.9, the oldest dropped).
const fs = require('node:fs');
const path = require('node:path');

function rotate(file, keep) {
  try { fs.unlinkSync(`${file}.${keep - 1}`); } catch { /* none */ }
  for (let i = keep - 2; i >= 1; i--) { try { fs.renameSync(`${file}.${i}`, `${file}.${i + 1}`); } catch { /* gap */ } }
  try { fs.renameSync(file, `${file}.1`); } catch { /* gone */ }
}

function appendLog(file, line, { maxBytes = 5 * 1024 * 1024, keep = 10 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let size = 0;
  try { size = fs.statSync(file).size; } catch { /* new file */ }
  const text = line.endsWith('\n') ? line : `${line}\n`;
  if (size > 0 && size + Buffer.byteLength(text) > maxBytes) rotate(file, keep);
  fs.appendFileSync(file, text);
}

module.exports = { appendLog };
