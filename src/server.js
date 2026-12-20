const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { openDb, migrate } = require('./db');

let config;
let db;
try {
  config = loadConfig(process.env, ['COOKIE_SECRET', 'INTERNAL_TOKEN']);
  db = openDb();
  const applied = migrate(db);
  if (applied.length) console.log(`Preços: applied migrations ${applied.join(', ')}`);
} catch (err) {
  console.error(`Preços: ${err.message}`);
  process.exit(1);
}

const server = createApp({ db, cookieSecret: config.cookieSecret, secureCookies: config.secureCookies, internalToken: process.env.INTERNAL_TOKEN, publicMode: process.env.PUBLIC_MODE === '1' }).listen(config.port, config.host, () => {
  console.log(`Preços listening on http://${config.host}:${config.port}`);
});

// Own-brand pairs: the owner's Aprovar / Rejeitar taps on Telegram (off without TELEGRAM_*).
const stopTaps = require('./equivalents').startTelegramDecisions(db);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => { stopTaps(); server.close(() => { db.close(); process.exit(0); }); });
}
