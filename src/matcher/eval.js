// Scores matcher results against a hand-checked test set (#37).
// Done when: 0 multipack mistakes, 0 wrong Continente matches accepted, every saved match has a reason.
const { isMultipack } = require('../size');

function scoreMatcher(set, linksByEan) {
  const rows = [];
  const totals = { right: 0, wrong: 0, missed: 0, multipack_mistakes: 0, continente_wrong: 0, without_reason: 0 };
  for (const p of set.products) {
    for (const [chain, expected] of Object.entries(p.expect)) {
      const link = (linksByEan[p.ean] || []).find((l) => l.chain === chain) || { status: 'pending' };
      const got = link.status === 'matched' ? String(link.pid) : null;
      let verdict;
      if (got === (expected === null ? null : String(expected))) verdict = 'right';
      else if (got === null) verdict = 'missed';
      else verdict = 'wrong';
      totals[verdict] += 1;
      if (verdict === 'wrong' && isMultipack(link.size || link.name) !== isMultipack(p.quantity || p.name)) totals.multipack_mistakes += 1;
      if (verdict === 'wrong' && chain === 'Continente') totals.continente_wrong += 1;
      if (link.status === 'matched' && !link.note) totals.without_reason += 1;
      rows.push({ ean: p.ean, name: p.name, chain, expected, got, verdict, note: link.note || '' });
    }
  }
  const done = totals.multipack_mistakes === 0 && totals.continente_wrong === 0 && totals.without_reason === 0;
  return { rows, totals, done };
}

module.exports = { scoreMatcher };
