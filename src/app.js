const path = require('node:path');
const express = require('express');
const { version } = require('../package.json');

function createApp({ db } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.locals.db = db;

  app.get('/health', (req, res) => {
    res.json({ ok: true, version, time: new Date().toISOString() });
  });

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));

  // Browser builds of npm packages, served from node_modules (no CDN: the app must work offline).
  const vendor = {
    'zxing-browser.min.js': require.resolve('@zxing/browser/umd/zxing-browser.min.js'),
  };
  app.get('/vendor/:file', (req, res, next) => {
    const file = vendor[req.params.file];
    if (!file) return next();
    res.type('application/javascript').sendFile(file, { maxAge: '7d' });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  return app;
}

module.exports = { createApp };
