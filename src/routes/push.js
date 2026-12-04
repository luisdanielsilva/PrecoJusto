const express = require('express');
const { saveSubscription, pushToUser, pushConfigured } = require('../push');
const { setWant, wants } = require('../settings');

function pushRoutes(db) {
  const r = express.Router();
  r.get('/push/key', (req, res) => res.json({ key: process.env.VAPID_PUBLIC_KEY || null, enabled: pushConfigured() && wants(db, req.user.id, 'push') }));
  r.post('/push/subscribe', express.json(), (req, res) => {
    if (!saveSubscription(db, req.user.id, req.body)) return res.status(400).json({ error: 'bad_subscription' });
    setWant(db, req.user.id, 'push', true);
    res.status(201).json({ ok: true });
  });
  r.post('/push/unsubscribe', express.json(), (req, res) => {
    if (req.body && req.body.endpoint) db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(req.body.endpoint, req.user.id);
    setWant(db, req.user.id, 'push', false);
    res.json({ ok: true });
  });
  // #92: "send me a test push" — proves the whole chain on a real iPhone.
  r.post('/push/test', async (req, res) => {
    const out = await pushToUser(db, req.user.id, { title: 'Preços', body: 'Notificação de teste: está a funcionar.', url: './' });
    res.status(out.reason ? 503 : 200).json(out);
  });
  return r;
}

module.exports = { pushRoutes };
