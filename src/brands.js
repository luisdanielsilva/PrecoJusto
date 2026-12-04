// Own brands (#118): the brand of a product (Open Food Facts / typed) → the chain that owns it, or null for a national brand.
function ownBrandChain(db, ean) {
  const p = db.prepare('SELECT brand, name FROM products WHERE ean = ?').get(ean);
  if (!p) return null;
  const brands = String(p.brand || '').split(',').map((b) => b.trim()).filter(Boolean);
  for (const b of brands) {
    const row = db.prepare('SELECT chain FROM brand_owners WHERE brand = ?').get(b);
    if (row) return row.chain;
  }
  // No brand recorded: a name that starts with a chain's own brand ("Iogurte Pingo Doce" doesn't, "Hacendado …" does).
  const first = String(p.name || '').trim().split(/\s+/).slice(0, 2).join(' ');
  const row = first && db.prepare('SELECT chain FROM brand_owners WHERE ? LIKE brand || \'%\' ORDER BY length(brand) DESC LIMIT 1').get(first);
  return !brands.length && row ? row.chain : null;
}

const earnsCents = (db, ean) => ownBrandChain(db, ean) === null;

module.exports = { ownBrandChain, earnsCents };
