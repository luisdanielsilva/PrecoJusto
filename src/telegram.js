// A Telegram message to the owner whenever someone adds a new product (owner, 2026-12-06). Off unless
// TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. It carries only the product (with its barcode, owner 2026-12-09),
// its first price and the alias of who added it (owner, 2026-12-07: the alias is public anyway; never their name, email
// or shop, as the privacy page says).
// The message waits for that person's first price for it (up to WAIT_MS); without one it goes out saying so.
// Also a message for every new account (owner, 2026-12-09): its alias and email, sent when the alias is picked,
// or after WAIT_MS saying "ainda sem alcunha". The privacy page says so.
const WAIT_MS = 10 * 60 * 1000;

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function telegramConfig(env = process.env) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  return token && chatId ? { token, chatId } : null;
}

async function sendTelegram({ token, chatId }, html, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(`telegram ${res.status}: ${body.description || 'error'}`);
  return body;
}

const euros = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;

function newUserMessage(u) {
  return `👤 <b>Novo membro no Preços</b>\nAlcunha: ${u.alias ? `<b>${esc(u.alias)}</b>` : '<i>ainda sem alcunha</i>'}\nEmail: ${esc(u.email)}`;
}

function newProductMessage(p, { appUrl = '', priceCents = null, by = null } = {}) {
  const what = [p.brand, p.quantity].filter(Boolean).map(esc).join(' · ');
  const link = appUrl ? `\n${esc(appUrl.replace(/\/?$/, '/'))}#/p/${encodeURIComponent(p.ean)}` : '';
  return `🆕 <b>Novo produto no Preços</b>\n${p.name ? `<b>${esc(p.name)}</b>` : '<i>sem nome</i>'}${what ? `\n${what}` : ''}
Código de barras: <code>${esc(p.ean)}</code>
Preço: ${priceCents ? euros(priceCents) : 'ainda sem preço'}${by ? `\nAdicionado por: ${esc(by)}` : ''}${link}`;
}

// Listen for new products. Each message is sent once the lookup ends or WAIT_MS passes, whichever comes first.
function attachTelegram(events, db, { config = telegramConfig(), fetchImpl = fetch, waitMs = WAIT_MS, appUrl = process.env.APP_URL || '', log = console } = {}) {
  if (!config) return false;
  const waiting = new Map(); // ean → { userId, send(priceCents) }
  const alias = db.prepare('SELECT alias FROM users WHERE id = ?').pluck();
  events.on('product:created', (product, meta = {}) => {
    const ean = product.ean;
    let sent = false;
    const send = (priceCents = null) => {
      if (sent) return;
      sent = true;
      waiting.delete(ean);
      clearTimeout(timer);
      const p = db.prepare('SELECT * FROM products WHERE ean = ?').get(ean);
      if (!p) return;
      const by = meta.userId ? alias.get(meta.userId) || null : null;
      sendTelegram(config, newProductMessage(p, { appUrl, priceCents, by }), { fetchImpl })
        .catch((err) => log.error(`telegram: ${err.message}`));
    };
    const timer = setTimeout(() => send(), waitMs);
    timer.unref?.();
    waiting.set(ean, { userId: meta.userId, send });
  });
  // The first price for a waiting product, saved by whoever added it, sends the message.
  events.on('purchase:created', (id) => {
    const pu = db.prepare('SELECT ean, user_id, price_cents FROM purchases WHERE id = ?').get(id);
    const w = pu && waiting.get(pu.ean);
    if (w && (!w.userId || w.userId === pu.user_id)) w.send(pu.price_cents);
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
      sendTelegram(config, newUserMessage(u), { fetchImpl }).catch((err) => log.error(`telegram: ${err.message}`));
    };
    const timer = setTimeout(send, waitMs);
    timer.unref?.();
    newUsers.set(userId, send);
  });
  events.on('user:alias', (userId) => { const send = newUsers.get(userId); if (send) send(); });
  return true;
}

module.exports = { attachTelegram, telegramConfig, sendTelegram, newProductMessage, newUserMessage };
