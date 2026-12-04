// 8 months of made-up prices with known answers, for checking stats, trend and graph by hand (#54).
// Never touches the real database.
const { addPendingLinks } = require('./chain-links');

const EAN = '5601234567892';
const day = (today, n) => new Date(new Date(`${today}T12:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10);

function seedDemo(db, today) {
  const users = db.prepare('SELECT COUNT(*) FROM users').pluck().get();
  if (users === 0) db.prepare("INSERT INTO users (name) VALUES ('Ana'), ('Rui')").run();
  const store = db.prepare('INSERT OR IGNORE INTO stores (id, chain, name, city, lat, lon) VALUES (?, ?, ?, ?, ?, ?)');
  store.run('demo/lidl', 'Lidl', 'Lidl (demo)', 'Braga', 41.55, -8.42);
  store.run('demo/continente', 'Continente', 'Continente (demo)', 'Braga', 41.56, -8.41);
  store.run('demo/pingodoce', 'Pingo Doce', 'Pingo Doce (demo)', 'Braga', 41.54, -8.43);
  db.prepare("INSERT OR IGNORE INTO products (ean, name, brand, quantity, off_status, name_source) VALUES (?, 'Leite meio-gordo (demo)', 'Demo', '1 L', 'found', 'user')").run(EAN);
  addPendingLinks(db, EAN, ['Continente', 'Pingo Doce']);
  db.prepare("UPDATE chain_links SET status = 'matched', pid = 'demo', url = 'https://www.pingodoce.pt/demo.html', name = 'Leite (demo)', note = 'demo' WHERE ean = ?").run(EAN);
  const op = db.prepare(`INSERT OR REPLACE INTO online_prices (ean, chain, day, price_cents, old_price_cents, promo, source) VALUES (?, ?, ?, ?, ?, ?, 'demo')`);
  for (let n = 240; n >= 0; n--) {
    op.run(EAN, 'Continente', day(today, n), n > 150 ? 89 : n > 60 ? 95 : 99, null, 0);
    const promo = n >= 40 && n <= 46;
    op.run(EAN, 'Pingo Doce', day(today, n), promo ? 79 : n > 120 ? 92 : 105, promo ? 105 : null, promo ? 1 : 0);
  }
  const buy = db.prepare('INSERT OR IGNORE INTO purchases (client_id, user_id, ean, store_id, price_cents, day) VALUES (?, ?, ?, ?, ?, ?)');
  buy.run('demo-paid-1', 1, EAN, 'demo/lidl', 89, day(today, 200));
  buy.run('demo-paid-2', 2, EAN, 'demo/continente', 95, day(today, 100));
  buy.run('demo-paid-3', 1, EAN, 'demo/pingodoce', 79, day(today, 43));
  buy.run('demo-paid-4', 1, EAN, 'demo/continente', 99, day(today, 10));
  return EAN;
}

module.exports = { seedDemo, DEMO_EAN: EAN };
