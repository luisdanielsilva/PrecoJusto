// A Telegram message to the owner whenever someone adds a new product (owner, 2026-12-06). Off unless
// TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. It says what the product is and who added it (their name and alias,
// as the owner asked: the chat is the owner's own); never their email or where they were.
// The message waits for the Open Food Facts lookup (up to WAIT_MS), so it can carry the product's name.
const WAIT_MS = 20000;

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

function newProductMessage(p, { appUrl = '', total = null, by = null } = {}) {
  const off = p.off_status === 'found' ? 'sim' : p.off_status === 'not_found' ? 'não' : 'ainda sem resposta';
  const what = [p.brand, p.quantity].filter(Boolean).map(esc).join(' · ');
  const link = appUrl ? `\n${esc(appUrl.replace(/\/?$/, '/'))}#/p/${encodeURIComponent(p.ean)}` : '';
  return `🆕 <b>Novo produto no Preços</b>\n${p.name ? `<b>${esc(p.name)}</b>` : '<i>sem nome</i>'}${what ? `\n${what}` : ''}
Código ${esc(p.ean)} · Open Food Facts: ${off}${by ? `\nAdicionado por: ${esc(by)}` : ''}${total ? `\nÉ o produto n.º ${total}.` : ''}${link}`;
}

// Listen for new products. Each message is sent once the lookup ends or WAIT_MS passes, whichever comes first.
function attachTelegram(events, db, { config = telegramConfig(), fetchImpl = fetch, waitMs = WAIT_MS, appUrl = process.env.APP_URL || '', log = console } = {}) {
  if (!config) return false;
  const waiting = new Map(); // ean → send()
  const who = db ? db.prepare("SELECT name, alias FROM users WHERE id = ?") : null;
  events.on('product:created', (product, meta = {}) => {
    const ean = product.ean;
    let sent = false;
    const send = () => {
      if (sent) return;
      sent = true;
      waiting.delete(ean);
      clearTimeout(timer);
      const p = db.prepare('SELECT * FROM products WHERE ean = ?').get(ean);
      if (!p) return;
      const total = db.prepare('SELECT COUNT(*) FROM products').pluck().get();
      const u = meta.userId ? who.get(meta.userId) : null;
      const by = u ? (u.alias && u.alias !== u.name ? `${u.name} (${u.alias})` : u.name) : null;
      sendTelegram(config, newProductMessage(p, { appUrl, total, by }), { fetchImpl })
        .catch((err) => log.error(`telegram: ${err.message}`));
    };
    const timer = setTimeout(send, waitMs);
    timer.unref?.();
    waiting.set(ean, send);
  });
  events.on('product:off-done', (ean) => { const send = waiting.get(ean); if (send) send(); });
  return true;
}

module.exports = { attachTelegram, telegramConfig, sendTelegram, newProductMessage };
