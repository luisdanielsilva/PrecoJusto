// Per matched link: the days in the window with no online price.
function daysBack(endDay, n) {
  const out = [];
  const d = new Date(`${endDay}T12:00:00Z`);
  for (let i = n - 1; i >= 0; i--) out.push(new Date(d.getTime() - i * 86400000).toISOString().slice(0, 10));
  return out;
}

function gapReport(db, { days = 7, endDay }) {
  const window = daysBack(endDay, days);
  const links = db.prepare(`SELECT l.ean, l.chain, l.fail_count, l.last_error, p.name FROM chain_links l JOIN products p ON p.ean = l.ean
    WHERE l.status = 'matched' ORDER BY l.chain, p.name`).all();
  const has = db.prepare('SELECT day FROM online_prices WHERE ean = ? AND chain = ? AND day BETWEEN ? AND ?');
  const rows = links.map((l) => {
    const seen = new Set(has.pluck().all(l.ean, l.chain, window[0], window.at(-1)));
    return { ...l, missing: window.filter((d) => !seen.has(d)) };
  });
  return { window, rows, complete: rows.length > 0 && rows.every((r) => r.missing.length === 0) };
}

module.exports = { gapReport, daysBack };
