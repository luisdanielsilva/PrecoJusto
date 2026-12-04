// "I'm at this chain": which items of my usual basket are cheaper here, and which are cheaper at another chain.
// Online prices of today or yesterday. Only the chain name is needed: no position ever reaches the server.
const { usualBasket } = require('./basket');

function basketHere(db, userId, chain, { today } = {}) {
  const yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
  const latest = db.prepare(`SELECT chain, price_cents, promo, MAX(day) AS day FROM online_prices
    WHERE ean = ? AND day >= ? AND day <= ? GROUP BY chain`);
  const cheaperHere = [];
  const cheaperElsewhere = [];
  for (const item of usualBasket(db, userId, { today })) {
    const prices = latest.all(item.ean, yesterday, today);
    const here = prices.find((p) => p.chain === chain);
    const others = prices.filter((p) => p.chain !== chain);
    if (!here || !others.length) continue;
    const best = others.reduce((m, p) => (p.price_cents < m.price_cents ? p : m));
    if (here.price_cents < best.price_cents) cheaperHere.push({ ean: item.ean, name: item.name, price_cents: here.price_cents, other_chain: best.chain, other_cents: best.price_cents, promo: !!here.promo });
    else if (best.price_cents < here.price_cents) cheaperElsewhere.push({ ean: item.ean, name: item.name, price_cents: here.price_cents, other_chain: best.chain, other_cents: best.price_cents, promo: !!best.promo });
  }
  const byGap = (a, b) => Math.abs(b.other_cents - b.price_cents) - Math.abs(a.other_cents - a.price_cents);
  return { chain, cheaper_here: cheaperHere.sort(byGap), cheaper_elsewhere: cheaperElsewhere.sort(byGap) };
}

module.exports = { basketHere };
