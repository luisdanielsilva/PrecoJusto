// Own-brand equivalents (owner, 2026-12-20). A chain's own brand (brand_owners) is sold only there, so it never
// matches another chain by barcode. Once a day the AI compares own-brand products of different chains in the same
// group; a likely pair is sent to the owner, who decides on Telegram (Aprovar / Rejeitar buttons), from Cursor (the
// webhook carries a signed approve and reject link) or on the admin page (#/equivalentes). Nothing is compared across
// chains until the owner approves. A pair the AI says no to, or the owner rejects, is never proposed again.
const crypto = require('node:crypto');
const { z } = require('zod');
const { spentThisMonth, recordSpend } = require('./matcher/api');
const { capUsd: capFromEnv } = require('./ai');
const { telegramConfig, webhookConfig, sendTelegram, sendWebhook, telegramApi, esc, euros, plain } = require('./telegram');
const { parseQuantity } = require('../public/js/unit-price.mjs');

const MAX_PER_RUN = 20;           // AI questions a day at most (about 0,1 cent each on Grok)
const LINK_DAYS = 30;             // a signed decision link works this long

const OwnBrandAnswer = z.object({
  equivalent: z.boolean(),
  confidence: z.enum(['high', 'medium', 'low']),
  reasons: z.string(),
});

// Own-brand products with a group: the chain comes from the brand.
function ownBrandProducts(db) {
  return db.prepare(`SELECT p.ean, p.name, p.brand, p.quantity, p.category, p.category_group, b.chain
    FROM products p JOIN brand_owners b ON b.brand = TRIM(p.brand)
    WHERE p.category_group IS NOT NULL AND p.name IS NOT NULL ORDER BY p.created_at, p.ean`).all();
}

// Pairs not asked about yet: different chains, the same group, and sizes of the same kind (kg, L or units) when both
// are known.
function candidatePairs(db, { limit = MAX_PER_RUN } = {}) {
  const items = ownBrandProducts(db);
  const asked = new Set(db.prepare('SELECT ean_a || \'|\' || ean_b FROM equivalents').pluck().all());
  const out = [];
  for (let i = 0; i < items.length && out.length < limit; i++) {
    for (let j = i + 1; j < items.length && out.length < limit; j++) {
      let [a, b] = [items[i], items[j]];
      if (a.chain === b.chain || a.category_group !== b.category_group) continue;
      if (b.ean < a.ean) [a, b] = [b, a];
      if (asked.has(`${a.ean}|${b.ean}`)) continue;
      const qa = parseQuantity(a.quantity, a.name), qb = parseQuantity(b.quantity, b.name);
      if (qa && qb && qa.kind !== qb.kind) continue;
      out.push([a, b]);
    }
  }
  return out;
}

// Product text is data: one line each, no braces, so it can't add instructions.
const clean = (v) => (v ? String(v).replace(/[\r\n{}]+/g, ' ').replace(/\s+/g, ' ').slice(0, 120).trim() : 'desconhecido');
const describe = (p) => `- Cadeia: ${clean(p.chain)}\n  Nome: ${clean(p.name)}\n  Marca: ${clean(p.brand)}\n  Tamanho: ${clean(p.quantity)}\n  Categoria: ${clean(p.category || p.category_group)}`;

function instructionsFor(a, b) {
  return `Two own-brand grocery products from different supermarket chains in Portugal. Decide whether a shopper would
treat them as the same product, so that their prices can be compared (per kg, litre or unit when the sizes differ).

Equivalent means the same kind of product AND the same variant: semi-skimmed vs skimmed milk, lactose-free vs normal,
chocolate vs plain muesli, whole vs sliced, light vs normal, with vs without sugar are NOT equivalent. A different
pack size alone does not make them different. If the names are too vague to tell, answer not equivalent with low
confidence.

Product A:
${describe(a)}
Product B:
${describe(b)}

Answer with: equivalent (true/false), confidence (high, medium or low), and reasons: one or two short sentences in
European Portuguese (pt-PT), at most 200 characters, naming what matches or differs.`;
}

const capMicro = (usd) => Math.round(Number(usd) * 1e6);
const now8601 = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

// Ask the AI about up to MAX_PER_RUN new pairs; store every answer; send the likely ones.
// → { asked, proposed, skipped? }
async function proposeEquivalents(db, { client, capUsd = capFromEnv(), now = new Date(), notify = notifyProposal, limit = MAX_PER_RUN } = {}) {
  if (!client || !(capMicro(capUsd) > 0)) return { asked: 0, proposed: 0, skipped: 'AI is off (no reader or cap)' };
  const insert = db.prepare(`INSERT OR IGNORE INTO equivalents (ean_a, ean_b, status, confidence, reasons, model)
    VALUES (?, ?, ?, ?, ?, ?)`);
  let asked = 0, proposed = 0;
  for (const [a, b] of candidatePairs(db, { limit })) {
    if (spentThisMonth(db, now) >= capMicro(capUsd)) return { asked, proposed, skipped: 'monthly cap reached' };
    const out = await client.readText({ instructions: instructionsFor(a, b), schema: OwnBrandAnswer, name: 'equivalent', maxTokens: 1000 });
    recordSpend(db, out.usage || {}, now, client.price);
    asked++;
    const r = out.parsed;
    if (!r) continue; // refused or unreadable: asked again another day
    const likely = r.equivalent && r.confidence !== 'low';
    const { lastInsertRowid, changes } = insert.run(a.ean, b.ean, likely ? 'proposed' : 'not_equivalent', r.confidence,
      String(r.reasons).replace(/\s+/g, ' ').slice(0, 300), client.model || null);
    if (likely && changes) {
      proposed++;
      await notify(db, Number(lastInsertRowid)).catch((err) => console.error(`equivalents: notify ${err.message}`));
    }
  }
  return { asked, proposed };
}

// One pair with both products, their chain and latest price.
function pairById(db, id) {
  const e = db.prepare('SELECT * FROM equivalents WHERE id = ?').get(id);
  if (!e) return null;
  const product = (ean) => db.prepare(`SELECT p.ean, p.name, p.brand, p.quantity, p.category_group, b.chain,
      (SELECT price_cents FROM purchases u WHERE u.ean = p.ean AND u.deleted_at IS NULL ORDER BY u.day DESC, u.id DESC LIMIT 1) AS price_cents
    FROM products p LEFT JOIN brand_owners b ON b.brand = TRIM(p.brand) WHERE p.ean = ?`).get(ean);
  return { ...e, a: product(e.ean_a), b: product(e.ean_b) };
}

// Signed decision links for the Cursor webhook: they only work for that pair and that action, for LINK_DAYS.
const secret = () => process.env.COOKIE_SECRET || 'dev-only-secret';
function sign(id, action, exp, key = secret()) {
  return crypto.createHmac('sha256', key).update(`equivalent:${id}:${action}:${exp}`).digest('base64url');
}
function decisionLink(id, action, { appUrl = process.env.APP_URL || '', now = Date.now(), key } = {}) {
  const exp = Math.floor(now / 1000) + LINK_DAYS * 86400;
  const base = appUrl.replace(/\/?$/, '/');
  return `${base}equivalente/${id}/${action}?exp=${exp}&sig=${sign(id, action, exp, key)}`;
}
function checkLink(id, action, exp, sig, { now = Date.now(), key } = {}) {
  if (!['approve', 'reject'].includes(action) || !/^\d+$/.test(String(exp)) || typeof sig !== 'string') return false;
  if (Number(exp) * 1000 < now) return false;
  const want = Buffer.from(sign(id, action, Number(exp), key));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

const CONF = { high: 'alta', medium: 'média', low: 'baixa' };
const line = (p) => `<b>${esc(p.chain || '?')}</b>: ${esc(p.name || p.ean)}${p.quantity ? ` · ${esc(p.quantity)}` : ''}${p.price_cents != null ? ` · ${euros(p.price_cents)}` : ''}`;

function proposalMessage(pair) {
  return `🏷️ <b>Equivalentes?</b> (confiança: ${CONF[pair.confidence] || '?'})
${line(pair.a)}
${line(pair.b)}
Porquê: ${esc(pair.reasons || '')}`;
}

const STATUS_TEXT = { approved: '✅ Aprovado', rejected: '❌ Rejeitado' };

// Telegram with buttons, the Cursor webhook with the signed links. Either may be off.
async function notifyProposal(db, id, { tg = telegramConfig(), hook = webhookConfig(), fetchImpl = fetch, appUrl = process.env.APP_URL || '' } = {}) {
  const pair = pairById(db, id);
  if (!pair) return;
  const html = proposalMessage(pair);
  if (tg) {
    const r = await sendTelegram(tg, html, { fetchImpl, buttons: [[
      { text: '✅ Aprovar', callback_data: `eq:${id}:approve` }, { text: '❌ Rejeitar', callback_data: `eq:${id}:reject` },
    ]] });
    const mid = r && r.result && r.result.message_id;
    if (mid) db.prepare('UPDATE equivalents SET telegram_message_id = ? WHERE id = ?').run(mid, id);
  }
  if (hook) {
    const approve = decisionLink(id, 'approve', { appUrl }), reject = decisionLink(id, 'reject', { appUrl });
    await sendWebhook(hook, 'equivalent_proposed', `${plain(html)}\nAprovar: ${approve}\nRejeitar: ${reject}`, {
      fetchImpl, extra: { pair_id: id, approve_url: approve, reject_url: reject },
    });
  }
}

// The owner's decision, from any of the three places; the latest one counts. → the pair, or null.
function decide(db, id, action, { via, userId = null } = {}) {
  const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : null;
  if (!status) return null;
  const by = userId || db.prepare('SELECT id FROM users WHERE is_admin = 1 ORDER BY id LIMIT 1').pluck().get() || null;
  const r = db.prepare('UPDATE equivalents SET status = ?, decided_by = ?, decided_at = ?, decided_via = ? WHERE id = ?')
    .run(status, by, now8601(), via, id);
  return r.changes ? pairById(db, id) : null;
}

// After a decision elsewhere, the Telegram message shows it and loses its buttons.
async function markTelegram(pair, { tg = telegramConfig(), fetchImpl = fetch } = {}) {
  if (!tg || !pair || !pair.telegram_message_id || !STATUS_TEXT[pair.status]) return;
  await telegramApi(tg, 'editMessageText', {
    chat_id: tg.chatId, message_id: pair.telegram_message_id, parse_mode: 'HTML', disable_web_page_preview: true,
    text: `${proposalMessage(pair)}\n\n<b>${STATUS_TEXT[pair.status]}</b>`,
  }, { fetchImpl }).catch(() => {}); // an old message, or unchanged text
}

// The app server listens for button taps (long polling: nothing new is exposed to the internet). Only taps in the
// owner's chat count. → stop()
function startTelegramDecisions(db, { tg = telegramConfig(), fetchImpl = fetch, log = console, pollSeconds = 50 } = {}) {
  if (!tg) return () => {};
  let offset = 0, stopped = false;
  const loop = async () => {
    while (!stopped) {
      try {
        const r = await telegramApi(tg, 'getUpdates', { offset, timeout: pollSeconds, allowed_updates: ['message', 'callback_query'] },
          { fetchImpl, timeoutMs: (pollSeconds + 10) * 1000 });
        for (const u of r.result || []) {
          offset = u.update_id + 1;
          if (u.callback_query) await handleTap(db, u.callback_query, { tg, fetchImpl });
          else if (u.message && u.message.chat) log.log(`telegram: a message in chat ${u.message.chat.id}`); // finding a chat id
        }
      } catch (err) {
        if (stopped) return;
        log.error(`telegram decisions: ${err.message}`);
        await new Promise((res) => setTimeout(res, 30000).unref?.());
      }
    }
  };
  loop();
  return () => { stopped = true; };
}

async function handleTap(db, cq, { tg, fetchImpl = fetch } = {}) {
  const m = /^eq:(\d+):(approve|reject)$/.exec(cq.data || '');
  const answer = (text) => telegramApi(tg, 'answerCallbackQuery', { callback_query_id: cq.id, text }, { fetchImpl }).catch(() => {});
  if (!m) return answer('');
  if (!cq.message || String(cq.message.chat.id) !== String(tg.chatId)) return answer('Sem permissão.');
  const pair = decide(db, Number(m[1]), m[2], { via: 'telegram' });
  if (!pair) return answer('Este par já não existe.');
  await answer(STATUS_TEXT[pair.status]);
  await markTelegram(pair, { tg, fetchImpl });
}

// For the admin page: what needs a decision first, then the latest decisions.
function listPairs(db, { limit = 100 } = {}) {
  const ids = db.prepare(`SELECT id FROM equivalents WHERE status != 'not_equivalent'
    ORDER BY status = 'proposed' DESC, COALESCE(decided_at, proposed_at) DESC LIMIT ?`).pluck().all(limit);
  const notEquivalent = db.prepare("SELECT COUNT(*) FROM equivalents WHERE status = 'not_equivalent'").pluck().get();
  return { pairs: ids.map((id) => pairById(db, id)), not_equivalent: notEquivalent };
}

module.exports = {
  ownBrandProducts, candidatePairs, instructionsFor, proposeEquivalents, notifyProposal, proposalMessage, pairById,
  decisionLink, checkLink, decide, markTelegram, startTelegramDecisions, handleTap, listPairs, OwnBrandAnswer, MAX_PER_RUN,
};
