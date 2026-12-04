// Endpoints for the server's own scripts (matcher, jobs). Never reachable from the phones:
// requests through `tailscale serve` carry forwarding/identity headers and are refused, and a token is required.
const crypto = require('node:crypto');
const express = require('express');
const { pendingWork } = require('./chain-links');

function internalOnly(token) {
  return (req, res, next) => {
    const proxied = req.get('x-forwarded-for') || req.get('tailscale-user-login') || req.get('x-forwarded-host');
    const addr = req.socket.remoteAddress || '';
    const local = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    const given = req.get('x-internal-token') || '';
    const ok = token && given.length === token.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
    if (proxied || !local || !ok) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}

function internalRoutes(db, token) {
  const r = express.Router();
  r.use(internalOnly(token));
  r.get('/pending', (req, res) => res.json({ pending: pendingWork(db) }));
  return r;
}

module.exports = { internalRoutes, internalOnly };
