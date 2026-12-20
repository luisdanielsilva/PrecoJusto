#!/usr/bin/env node
// Owner tool for the new-product Telegram bot.
//   node scripts/telegram.js chats   — after you send any message to the bot: lists the chats it sees, with their ids
//                                      (put yours in .env as TELEGRAM_CHAT_ID). Needs TELEGRAM_BOT_TOKEN. While the app
//                                      runs with TELEGRAM_* set it reads the updates itself (own-brand pair buttons), so
//                                      this sees nothing: look for "telegram: a message in chat" in its log instead.
//   node scripts/telegram.js test    — sends a test message to TELEGRAM_CHAT_ID.
//   node scripts/telegram.js webhook — sends a test message to GROKBOT_WEBHOOK_URL (event "test").
const { telegramConfig, sendTelegram, webhookConfig, sendWebhook } = require('../src/telegram');

(async () => {
  const cmd = process.argv[2];
  if (cmd === 'webhook') {
    const hook = webhookConfig();
    if (!hook) { console.error('GROKBOT_WEBHOOK_URL is not set'); process.exit(2); }
    await sendWebhook(hook, 'test', '✅ Preços: o webhook está ligado. Vais receber aqui uma mensagem por cada produto novo e por cada membro novo.');
    console.log('sent');
    return;
  }
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) { console.error('TELEGRAM_BOT_TOKEN is not set'); process.exit(2); }
  if (cmd === 'chats') {
    const r = await (await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(10000) })).json();
    if (!r.ok) { console.error(r.description); process.exit(1); }
    const chats = new Map();
    for (const u of r.result) { const c = (u.message || u.channel_post || {}).chat; if (c) chats.set(c.id, c); }
    if (!chats.size) console.log('no chats yet: send any message to the bot in Telegram, then run this again');
    for (const c of chats.values()) console.log(`${c.id}\t${c.type}\t${c.title || c.username || c.first_name || ''}`);
  } else if (cmd === 'test') {
    const config = telegramConfig();
    if (!config) { console.error('TELEGRAM_CHAT_ID is not set'); process.exit(2); }
    await sendTelegram(config, '✅ <b>Preços</b>: o bot está ligado. Vais receber aqui uma mensagem por cada produto novo e por cada membro novo.');
    console.log('sent');
  } else {
    console.error('usage: node scripts/telegram.js chats|test|webhook'); process.exit(2);
  }
})().catch((err) => { console.error(err.message); process.exit(1); });
