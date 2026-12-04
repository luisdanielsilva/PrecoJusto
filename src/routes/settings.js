const express = require('express');
const { wants, setWant, checkUnsubscribe, EMAIL_CHANNELS } = require('../settings');
const { healthDetails } = require('../health');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function settingsRoutes(db) {
  const r = express.Router();
  r.get('/settings', (req, res) => {
    const u = db.prepare('SELECT email FROM users WHERE id = ?').get(req.user.id);
    res.json({ email: u.email, channels: Object.entries(EMAIL_CHANNELS).map(([channel, label]) => ({ channel, label, enabled: wants(db, req.user.id, channel) })) });
  });
  // Logged-in users only (this router sits behind requireUser).
  r.get('/health/details', (req, res) => res.json(healthDetails(db)));
  r.post('/settings/:channel', express.json(), (req, res) => {
    if (!EMAIL_CHANNELS[req.params.channel] || typeof (req.body && req.body.enabled) !== 'boolean') return res.status(400).json({ error: 'bad_request' });
    setWant(db, req.user.id, req.params.channel, req.body.enabled);
    res.json({ channel: req.params.channel, enabled: req.body.enabled });
  });
  return r;
}

// Works without being logged in. GET only shows a confirmation (mail scanners open links on their own);
// POST unsubscribes — also the RFC 8058 one-click POST that mail apps send for List-Unsubscribe-Post.
function unsubscribeRoutes(db, secret) {
  const r = express.Router();
  const page = (title, body) => `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:17px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0;padding:32px 16px;background:#f6f7f6;color:#1a1a1a}
@media (prefers-color-scheme:dark){body{background:#0f1110;color:#eef1ef}}main{max-width:420px;margin:0 auto}button{font:inherit;border:0;border-radius:12px;padding:12px 18px;background:#0b7a3e;color:#fff}</style></head>
<body><main><h1 style="font-size:1.3rem">${esc(title)}</h1>${body}</main></body></html>`;
  r.get('/unsubscribe', (req, res) => {
    const ok = checkUnsubscribe(secret, req.query);
    if (!ok) return res.status(400).type('html').send(page('Link inválido', '<p>Este link não é válido. Podes mudar os emails em Definições, na app.</p>'));
    res.type('html').send(page('Deixar de receber este email?', `<p>${esc(EMAIL_CHANNELS[ok.channel])}.</p>
      <form method="post" action="unsubscribe?u=${ok.userId}&amp;c=${esc(ok.channel)}&amp;s=${esc(req.query.s)}"><button type="submit">Sim, deixar de receber</button></form>`));
  });
  r.post('/unsubscribe', express.urlencoded({ extended: false }), (req, res) => {
    const ok = checkUnsubscribe(secret, { ...req.query, ...req.body });
    if (!ok) return res.status(400).type('html').send(page('Link inválido', '<p>Este link não é válido.</p>'));
    setWant(db, ok.userId, ok.channel, false);
    res.type('html').send(page('Feito', `<p>Já não vais receber: ${esc(EMAIL_CHANNELS[ok.channel]).toLowerCase()}. Podes voltar a ligar em Definições, na app.</p>`));
  });
  return r;
}

module.exports = { settingsRoutes, unsubscribeRoutes };
