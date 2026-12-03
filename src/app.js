const express = require('express');
const { version } = require('../package.json');

function createApp({ db } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.locals.db = db;

  app.get('/health', (req, res) => {
    res.json({ ok: true, version });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  return app;
}

module.exports = { createApp };
