#!/usr/bin/env node
// usage: node scripts/basket.js propose        — print and save a proposal for the Braga basket
//        node scripts/basket.js approve <id>   — make it the basket behind the index (the owner's decision)
const { openDb, migrate } = require('../src/db');
const { proposeBasket, saveProposal, approveBasket } = require('../src/basket-index');

const db = openDb();
migrate(db);
const [cmd, id] = process.argv.slice(2);
if (cmd === 'propose') {
  const p = proposeBasket(db);
  if (!p.items.length) console.log('Not enough verified prices yet: no product is sold by 3+ chains in the last 60 days.');
  else {
    const newId = saveProposal(db, p);
    console.log(`Proposal #${newId} for ${p.city}, ${p.items.length} products:`);
    for (const i of p.items) console.log(`  ${i.ean}  ${i.name || '?'} (${i.brand || '?'}) — ${i.chains} chains`);
    console.log(`Approve with: node scripts/basket.js approve ${newId}`);
  }
} else if (cmd === 'approve' && id) {
  console.log(approveBasket(db, Number(id)) ? `Basket #${id} approved.` : 'No such basket.');
} else console.error('usage: node scripts/basket.js propose | approve <id>');
db.close();
