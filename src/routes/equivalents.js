// Own-brand equivalents: the admin page's API, and the signed decision links sent to the Cursor webhook.
const express = require('express');
const { isAdmin } = require('./moderation');
const eq = require('../equivalents');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (p) => p && { ...p };

// Under /api, behind the sign-in: the admin only.
function equivalentRoutes(db) {
  const r = express.Router();
  const admin = (req, res, next) => (isAdmin(db, req.user) ? next() : res.status(403).json({ error: 'admins_only' }));
  r.get('/equivalents', admin, (req, res) => res.json(eq.listPairs(db)));
  r.post('/equivalents/:id', admin, express.json(), async (req, res) => {
    const action = req.body && req.body.action;
    if (!['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'bad_action' });
    const pair = eq.decide(db, Number(req.params.id), action, { via: 'app', userId: req.user.id });
    if (!pair) return res.status(404).json({ error: 'not_found' });
    eq.markTelegram(pair).catch(() => {});
    res.json({ pair: json(pair) });
  });
  return r;
}

// Public, but only with a valid signature for that pair and action. Opening the link shows the pair and a button;
// only a POST decides, so a link preview can't approve anything. An automation POSTs the same URL.
function equivalentLinkRoutes(db) {
  const r = express.Router();
  const page = (title, body) => `<!DOCTYPE html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Preços</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;color:#1d2a24}h1{font-size:1.3rem}
.p{background:#f4f6f5;border-radius:.6rem;padding:.6rem .8rem;margin:.5rem 0}button{font:inherit;padding:.7rem 1.2rem;border:0;border-radius:.6rem;background:#1f7a4d;color:#fff}
button.no{background:#b3261e}.muted{color:#5b6b63}</style></head><body>${body}</body></html>`;
  const product = (p) => `<div class="p"><strong>${esc(p.chain || '?')}</strong>: ${esc(p.name || p.ean)}${p.quantity ? ` · ${esc(p.quantity)}` : ''}</div>`;
  const check = (req, res) => {
    const id = Number(req.params.id), action = req.params.action;
    if (!eq.checkLink(id, action, req.query.exp, req.query.sig)) {
      res.status(403).type('html').send(page('Ligação inválida', '<h1>Ligação inválida ou expirada</h1><p class="muted">Decide no Telegram ou na página Equivalentes da app.</p>'));
      return null;
    }
    const pair = eq.pairById(db, id);
    if (!pair) { res.status(404).type('html').send(page('Não encontrado', '<h1>Este par já não existe.</h1>')); return null; }
    return { id, action, pair };
  };
  const verb = (a) => (a === 'approve' ? 'Aprovar' : 'Rejeitar');
  r.get('/equivalente/:id/:action', (req, res) => {
    const c = check(req, res);
    if (!c) return;
    const done = c.pair.status === 'approved' ? 'Já está aprovado.' : c.pair.status === 'rejected' ? 'Já está rejeitado.' : '';
    res.type('html').send(page(`${verb(c.action)} equivalentes`, `<h1>${verb(c.action)}: são equivalentes?</h1>
${product(c.pair.a)}${product(c.pair.b)}<p class="muted">${esc(c.pair.reasons || '')}</p>${done ? `<p><strong>${done}</strong></p>` : ''}
<form method="post" action="${esc(c.action + req.originalUrl.slice(req.originalUrl.indexOf('?')))}"><button type="submit"${c.action === 'reject' ? ' class="no"' : ''}>${verb(c.action)}</button></form>`));
  });
  r.post('/equivalente/:id/:action', async (req, res) => {
    const c = check(req, res);
    if (!c) return;
    const pair = eq.decide(db, c.id, c.action, { via: 'link' });
    eq.markTelegram(pair).catch(() => {});
    if (!(req.get('accept') || '').includes('text/html')) return res.json({ ok: true, id: c.id, status: pair.status });
    res.type('html').send(page('Decidido', `<h1>${pair.status === 'approved' ? '✅ Aprovado' : '❌ Rejeitado'}</h1>${product(pair.a)}${product(pair.b)}`));
  });
  return r;
}

module.exports = { equivalentRoutes, equivalentLinkRoutes };
