#!/usr/bin/env node
// Daily price tracker (no AI). `--test <url>` checks one page by hand and writes nothing.
const { fetchPrice } = require('../src/tracker/fetch');

const { formatPrice } = require('../public/js/format.mjs');

async function testOne(url) {
  const r = await fetchPrice(url);
  if (r.skipped) { console.log(`${r.error}`); return 2; }
  console.log(`chain:   ${r.chain || '?'}`);
  console.log(`HTTP:    ${r.status ?? '—'}`);
  if (r.price) {
    console.log(`price:   ${formatPrice(r.price.price_cents)}`);
    console.log(`promo:   ${r.price.old_price_cents ? `yes, was ${formatPrice(r.price.old_price_cents)}${r.price.promo_until ? `, until ${r.price.promo_until}` : ''}` : 'no'}`);
    console.log(`reader:  ${r.price.source}`);
    console.log(`product: ${r.price.name || '?'} (${r.price.brand || '?'}), pid ${r.price.pid || '?'}`);
    return 0;
  }
  console.log(`FAILED:  ${r.error}`);
  return 1;
}

const args = process.argv.slice(2);
if (args[0] === '--test' && args[1]) {
  testOne(args[1]).then((code) => { process.exitCode = code; });
} else if (args[0] === '--test') {
  console.error('usage: node scripts/tracker.js --test <url>');
  process.exitCode = 2;
} else {
  require('../src/tracker/run').main().then((code) => { process.exitCode = code; });
}
