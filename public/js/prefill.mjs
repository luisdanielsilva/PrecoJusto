// Which online price may prefill the price box: same chain as the store, from today or yesterday only.
export function prefillFor(links, chain, today) {
  const link = (links || []).find((l) => l.chain === chain && l.status === 'matched' && l.latest);
  if (!link) return null;
  const yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
  if (link.latest.day !== today && link.latest.day !== yesterday) return null;
  return { price_cents: link.latest.price_cents, day: link.latest.day, promo: !!link.latest.promo, chain };
}
