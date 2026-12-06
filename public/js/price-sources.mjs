// Open Prices is the fallback (owner, 2026-12-06): it shows only when nothing better is known for the product:
// no price of yours (or anyone's you can see), no chain price, no verified community price.
export function needsFallback({ purchases = [], links = [], community = null } = {}) {
  if (purchases.length) return false;
  if (links.some((l) => l.status === 'matched' && l.latest)) return false;
  if (community && ((community.chains && community.chains.length) || (community.teaser && community.teaser.prices))) return false;
  return true;
}
