const path = require('node:path');
const { EventEmitter } = require('node:events');
const express = require('express');
const { version } = require('../package.json');
const { identify, requireUser, identityRoutes } = require('./identity');
const { productRoutes } = require('./routes/products');
const { storeRoutes } = require('./routes/stores');
const { purchaseRoutes } = require('./routes/purchases');
const { basketRoutes } = require('./routes/basket');
const { settingsRoutes, unsubscribeRoutes } = require('./routes/settings');
const { authRoutes } = require('./auth');
const { receiptRoutes } = require('./routes/receipts');
const { communityRoutes } = require('./routes/community');
const { pushRoutes } = require('./routes/push');
const { dealRoutes } = require('./routes/deals');
const { forumRoutes } = require('./routes/forum');
const { moderationRoutes, notBanned } = require('./routes/moderation');
const { buildServiceWorker } = require('./pwa');
const { attachOff } = require('./off');
const { attachChainLinks } = require('./chain-links');
const { internalRoutes } = require('./internal');
const { attachMatcherTrigger } = require('./matcher/trigger');

function createApp({ db, cookieSecret = 'dev-only-secret', secureCookies = false, off = {}, internalToken = null, chains, matcher = {}, auth = {}, publicMode = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Behind nginx (Part 2) the visitor's IP is in X-Forwarded-For; only the local proxy is trusted to set it.
  app.set('trust proxy', 'loopback');
  app.locals.db = db;
  // Background work (Open Food Facts, matcher) listens here, so requests never wait for it.
  const events = new EventEmitter();
  app.locals.events = events;
  if (db) attachChainLinks(events, db, chains);
  if (db && off.enabled !== false) attachOff(events, db, off);
  if (db) attachMatcherTrigger(events, matcher);

  app.get('/health', (req, res) => {
    res.json({ ok: true, version, time: new Date().toISOString(), public: publicMode });
  });

  // Browser builds of npm packages, served from node_modules (no CDN: the app must work offline).
  const vendor = {
    'zxing-browser.min.js': require.resolve('@zxing/browser/umd/zxing-browser.min.js'),
  };

  const sw = buildServiceWorker(vendor);
  app.locals.swVersion = sw.version;
  app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache').type('application/javascript').send(sw.body);
  });

  app.use(express.static(path.join(__dirname, '..', 'public'), {
    index: 'index.html',
    setHeaders: (res, file) => {
      if (file.endsWith('.webmanifest')) res.type('application/manifest+json');
      // Shell files are versioned through the service worker; let the browser revalidate them.
      res.set('Cache-Control', 'no-cache');
    },
  }));
  app.get('/vendor/:file', (req, res, next) => {
    const file = vendor[req.params.file];
    if (!file) return next();
    res.type('application/javascript').sendFile(file, { maxAge: '7d' });
  });

  if (db) {
    // Internal endpoints first: they don't go through the phone identity checks.
    app.use('/api/internal', internalRoutes(db, internalToken));
    app.use(unsubscribeRoutes(db, cookieSecret));
    // The basket index is public (#106–#107): aggregated community prices only, no person, no online prices.
    app.get('/api/boost', (req, res) => {
      const { boostStatus } = require('./boost');
      res.set('Cache-Control', 'public, max-age=300').json(boostStatus(db, new Date().toISOString().slice(0, 10)));
    });
    app.get('/api/deals/headlines', (req, res) => {
      const { dealHeadlines } = require('./routes/deals');
      res.set('Cache-Control', 'public, max-age=300').json({ deals: dealHeadlines(db) });
    });
    app.get('/api/index', (req, res) => {
      const { publicIndex } = require('./basket-index');
      const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : undefined;
      const idx = publicIndex(db, { month });
      res.set('Cache-Control', 'public, max-age=600').json(idx || { basket: null, chains: [] });
    });
    app.use(authRoutes(db, { secureCookies, ...auth }));
    const api = express.Router();
    api.use(identify(db, cookieSecret, { publicMode }));
    api.use(identityRoutes(db, cookieSecret, { secureCookies, publicMode }));
    api.use(requireUser); // every /api route below needs a known user
    api.use(notBanned(db));
    api.use(moderationRoutes(db));
    api.use(productRoutes(db, events, { matcherEnabled: matcher.enabled ?? Boolean(process.env.MATCHER_MCP), publicMode }));
    api.use(storeRoutes(db));
    api.use(purchaseRoutes(db));
    api.use(basketRoutes(db));
    api.use(settingsRoutes(db));
    api.use(receiptRoutes(db));
    api.use(communityRoutes(db));
    api.use(require('./routes/stats').statsRoutes(db));
    api.use(pushRoutes(db));
    api.use(dealRoutes(db));
    api.use(forumRoutes(db));
    app.use('/api', api);
  }

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  return app;
}

module.exports = { createApp };
