#!/usr/bin/env node
// Do online prices match shelf prices? Needs at least 30 same-day pairs to mean anything (#55).
const { openDb, migrate } = require('../src/db');
const { onlineVsShelf } = require('../src/gap');
const { formatPrice } = require('../public/js/format.mjs');

const db = openDb();
migrate(db);
const { summary, worst, enough, warn } = onlineVsShelf(db);
console.log(`pairs (paid and online, same chain, same day): ${summary.pairs}${enough ? '' : ' — fewer than 30, not conclusive yet'}`);
if (summary.pairs) {
  console.log(`equal: ${summary.equal_share}% · differing: ${summary.differing_share}% · average difference ${formatPrice(Math.abs(summary.avg_diff_cents))} ${summary.avg_diff_cents > 0 ? '(shelf dearer)' : summary.avg_diff_cents < 0 ? '(shelf cheaper)' : ''} · average |gap| ${summary.avg_abs_pct}%`);
  console.log('worst cases:');
  for (const w of worst) console.log(`  ${w.day} ${w.chain} ${w.name || w.ean}: paid ${formatPrice(w.paid)}, online ${formatPrice(w.online)} (${w.pct > 0 ? '+' : ''}${w.pct}%)${w.promo ? ' [online promotion]' : ''}`);
}
if (warn) console.log('MORE THAN 20% DIFFER: keep labelling online prices as "preço online" everywhere, and discuss.');
db.close();
