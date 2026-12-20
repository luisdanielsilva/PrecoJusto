// A Telegram message to the owner whenever someone adds a new product (owner, 2026-12-06). Off unless
// TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. It carries only the product (with its barcode, owner 2026-12-09),
// its first price and the alias of who saved it (owner, 2026-12-07: the alias is public anyway; never their name, email
// or shop, as the privacy page says).
// It goes out when the product's first price is saved, once (products.announced_at): a scan alone sends nothing
// (owner, 2026-12-10: only a price really entered by someone is communicated).
// Also a message for every new account (owner, 2026-12-09): its alias and email, sent when the alias is picked,
// or after WAIT_MS saying "ainda sem alcunha". The privacy page says so.
// The same messages also go, as plain text, to a webhook (owner, 2026-12-12): POST {event, message} to
// GROKBOT_WEBHOOK_URL with GROKBOT_WEBHOOK_AUTH as the Authorization header. Events: new_product, new_member.
// Either channel works alone; with neither set, nothing is attached.
const WAIT_MS = 10 * 60 * 1000;

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function telegramConfig(env = process.env) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  return token && chatId ? { token, chatId } : null;
}

// Any Bot API method → its `result`; throws on an error answer.
async function telegramApi({ token }, method, params, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(`telegram ${res.status}: ${body.description || 'error'}`);
  return body;
}

// `buttons`: rows of { text, callback_data } (the own-brand pairs' Aprovar / Rejeitar).
async function sendTelegram(config, html, { fetchImpl = fetch, timeoutMs = 10000, buttons = null } = {}) {
  return telegramApi(config, 'sendMessage', {
    chat_id: config.chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true,
    ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
  }, { fetchImpl, timeoutMs });
}

function webhookConfig(env = process.env) {
  const url = (env.GROKBOT_WEBHOOK_URL || '').trim();
  const auth = (env.GROKBOT_WEBHOOK_AUTH || '').trim();
  return /^https?:\/\//.test(url) ? { url, auth } : null;
}

// `extra`: more fields for the receiver (the own-brand pairs' approve_url / reject_url).
async function sendWebhook({ url, auth }, event, message, { fetchImpl = fetch, timeoutMs = 10000, extra = {} } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.authorization = auth;
  const res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify({ event, message, ...extra }), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
}

// The Telegram HTML as plain text: tags dropped, entities back to characters.
const plain = (html) => html.replace(/<[^>]*>/g, '').replace(/&(lt|gt|amp);/g, (_, e) => ({ lt: '<', gt: '>', amp: '&' }[e]));

const euros = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;

function newUserMessage(u) {
  return `👤 <b>Novo membro no Preços</b>\nAlcunha: ${u.alias ? `<b>${esc(u.alias)}</b>` : '<i>ainda sem alcunha</i>'}\nEmail: ${esc(u.email)}`;
}

function newProductMessage(p, { appUrl = '', priceCents = null, by = null } = {}) {
  const what = [p.brand, p.quantity].filter(Boolean).map(esc).join(' · ');
  const link = appUrl ? `\n${esc(appUrl.replace(/\/?$/, '/'))}#/p/${encodeURIComponent(p.ean)}` : '';
  return `🆕 <b>Novo produto no Preços</b>\n${p.name ? `<b>${esc(p.name)}</b>` : '<i>sem nome</i>'}${what ? `\n${what}` : ''}
Código de barras: <code>${esc(p.ean)}</code>
Preço: ${euros(priceCents)}${by ? `\nAdicionado por: ${esc(by)}` : ''}${link}`;
}

// Listen for first prices and new accounts; each message goes to every channel that is set up.
function attachNotifications(events, db, { config = telegramConfig(), webhook = webhookConfig(), fetchImpl = fetch, waitMs = WAIT_MS, appUrl = process.env.APP_URL || '', log = console } = {}) {
  if (!config && !webhook) return false;
  const notify = (event, html) => {
    if (config) sendTelegram(config, html, { fetchImpl }).catch((err) => log.error(`telegram: ${err.message}`));
    if (webhook) sendWebhook(webhook, event, plain(html), { fetchImpl }).catch((err) => log.error(`webhook: ${err.message}`));
  };
  const alias = db.prepare('SELECT alias FROM users WHERE id = ?').pluck();
  const purchase = db.prepare('SELECT ean, user_id, price_cents FROM purchases WHERE id = ?');
  const claim = db.prepare("UPDATE products SET announced_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE ean = ? AND announced_at IS NULL");
  // The product's first saved price announces it, once.
  events.on('purchase:created', (id) => {
    const pu = purchase.get(id);
    if (!pu || claim.run(pu.ean).changes !== 1) return;
    const p = db.prepare('SELECT * FROM products WHERE ean = ?').get(pu.ean);
    notify('new_product', newProductMessage(p, { appUrl, priceCents: pu.price_cents, by: alias.get(pu.user_id) || null }));
  });
  // New accounts: the message waits for the alias (the app asks for it right after the first sign-in).
  const newUsers = new Map(); // user id → send()
  events.on('user:created', (userId) => {
    if (newUsers.has(userId)) return;
    const send = () => {
      newUsers.delete(userId);
      clearTimeout(timer);
      const u = db.prepare('SELECT alias, email FROM users WHERE id = ?').get(userId);
      if (!u) return; // deleted in the meantime
      notify('new_member', newUserMessage(u));
    };
    const timer = setTimeout(send, waitMs);
    timer.unref?.();
    newUsers.set(userId, send);
  });
  events.on('user:alias', (userId) => { const send = newUsers.get(userId); if (send) send(); });
  return true;
}

module.exports = { attachNotifications, attachTelegram: attachNotifications, telegramConfig, telegramApi, sendTelegram, esc, euros, webhookConfig, sendWebhook, plain, newProductMessage, newUserMessage };
