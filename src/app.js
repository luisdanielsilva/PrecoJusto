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
const { errorMessage } = require('../public/js/errors.mjs');
const { attachOff } = require('./off');
const { attachChainLinks } = require('./chain-links');
const { internalRoutes } = require('./internal');
const { attachMatcherTrigger } = require('./matcher/trigger');

function createApp({ db, cookieSecret = 'dev-only-secret', secureCookies = false, off = {}, internalToken = null, chains, matcher = {}, auth = {}, publicMode = false, telegram = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Behind nginx (Part 2) the visitor's IP is in X-Forwarded-For; only the local proxy is trusted to set it.
  app.set('trust proxy', 'loopback');
  // Any error answer without a message gets one in pt-PT, so a code like 'not_found' never reaches a screen.
  app.use((req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body) => json(res.statusCode >= 400 && body && body.error && !body.message
      ? { ...body, message: errorMessage(body.error, res.statusCode) } : body);
    next();
  });
  app.locals.db = db;
  // Background work (Open Food Facts, matcher) listens here, so requests never wait for it.
  const events = new EventEmitter();
  app.locals.events = events;
  if (db) attachChainLinks(events, db, chains);
  if (db && off.enabled !== false) attachOff(events, db, off);
  if (db) attachMatcherTrigger(events, matcher);
  // New products → a Telegram message to the owner (off without TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID).
  if (db && telegram !== false) require('./telegram').attachNotifications(events, db, telegram);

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
    app.use(require('./routes/equivalents').equivalentLinkRoutes(db));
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
    app.use(authRoutes(db, { secureCookies, events, ...auth }));
    const api = express.Router();
    api.use(identify(db, cookieSecret, { publicMode }));
    api.use(identityRoutes(db, cookieSecret, { secureCookies, publicMode }));
    api.use(requireUser); // every /api route below needs a known user
    api.use(notBanned(db));
    api.use(moderationRoutes(db));
    api.use(require('./routes/equivalents').equivalentRoutes(db));
    api.use(productRoutes(db, events, { matcherEnabled: matcher.enabled ?? Boolean(process.env.MATCHER_MCP), publicMode }));
    api.use(storeRoutes(db));
    api.use(purchaseRoutes(db, { publicMode }));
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

  // Unknown address: a page in Portuguese for a browser, JSON for the app.
  app.use((req, res) => {
    if (!req.path.startsWith('/api') && /text\/html/.test(req.get('accept') || '')) {
      return res.status(404).type('html').send(`<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Página não encontrada · Preços</title><link rel="stylesheet" href="legal.css"></head><body><main><h1>Página não encontrada</h1>
<p>Esta página não existe.</p><p><a href="./">Voltar ao Preços</a></p></main></body></html>`);
    }
    res.status(404).json({ error: 'not_found', message: errorMessage('not_found', 404) });
  });

  // Anything unexpected: logged here, a message in Portuguese for the person (never a stack trace).
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    const code = status >= 500 ? 'server_error' : status === 413 ? 'too_large' : 'bad_request';
    res.status(status).json({ error: code, message: errorMessage(code, status) });
  });

  return app;
}

module.exports = { createApp };
