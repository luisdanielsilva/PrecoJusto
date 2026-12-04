// Scores receipt readings against hand-checked answers (#88). A line counts as right when its price matches
// a still-unused expected line whose text has the same normalised start.
const { lineKey } = require('./line-map');

function scoreReceipt(expected, got) {
  const want = expected.lines.map((l) => ({ ...l, key: lineKey(l.text), used: false }));
  let right = 0;
  for (const g of got.lines) {
    const k = lineKey(g.text);
    const hit = want.find((w) => !w.used && w.price_cents === g.price_cents && (k.startsWith(w.key.slice(0, 6)) || w.key.startsWith(k.slice(0, 6))));
    if (hit) { hit.used = true; right += 1; }
  }
  const missed = want.filter((w) => !w.used).length;
  const extra = got.lines.length - right;
  return {
    lines_expected: want.length, right, missed, extra,
    corrections: missed + extra,
    total_ok: expected.total_cents === got.total_cents,
    date_ok: expected.date === got.date,
    chain_ok: (expected.chain || '').toLowerCase() === (got.chain || '').toLowerCase(),
  };
}

module.exports = { scoreReceipt };
