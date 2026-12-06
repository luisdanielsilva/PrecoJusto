// The discussion bot (#113): once a week, a thread started from real data, always labelled as a bot (EU AI Act).
const { median } = require('../public/js/stats.mjs');
const { spentThisMonth, recordSpend } = require('./matcher/api');
const { addPost } = require('./routes/forum');
const { DEFAULT_CITY } = require('./aggregates');

// The clearest change: a product whose verified median moved most between the last 30 days and the 30 before (≥ 3 prices each).
function findTopic(db, { now = new Date(), city = DEFAULT_CITY } = {}) {
  const day = (n) => new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10);
  const rows = db.prepare(`SELECT p.ean, pr.name, p.price_cents, p.day FROM purchases p JOIN products pr ON pr.ean = p.ean JOIN stores s ON s.id = p.store_id
    WHERE p.status = 'verified' AND p.deleted_at IS NULL AND p.day >= ? AND COALESCE(s.city, ?) = ?`).all(day(60), DEFAULT_CITY, city);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.ean)) by.set(r.ean, { name: r.name, now: [], before: [] });
    by.get(r.ean)[r.day >= day(30) ? 'now' : 'before'].push(r.price_cents);
  }
  let best = null;
  for (const [ean, v] of by) {
    if (v.now.length < 3 || v.before.length < 3 || !v.name) continue;
    const a = median(v.before); const b = median(v.now);
    const pct = Math.round(((b - a) / a) * 1000) / 10;
    if (Math.abs(pct) >= 5 && (!best || Math.abs(pct) > Math.abs(best.pct))) best = { ean, name: v.name, before_cents: a, now_cents: b, pct, city };
  }
  return best;
}

async function postWeeklyThread(db, { client, capUsd = process.env.CLAUDE_MONTHLY_CAP_USD || process.env.MATCHER_MONTHLY_CAP_USD, now = new Date() } = {}) {
  const topic = findTopic(db, { now });
  if (!topic) return { posted: false, reason: 'no clear change in the data this week' };
  const capMicro = Math.round(Number(capUsd) * 1e6);
  if (!(capMicro > 0) || spentThisMonth(db, now) >= capMicro) return { posted: false, reason: 'Claude API not configured or monthly cap reached' };
  const facts = `${topic.name} em ${topic.city}: mediana dos preços verificados ${(topic.before_cents / 100).toFixed(2).replace('.', ',')} € há um mês, ${(topic.now_cents / 100).toFixed(2).replace('.', ',')} € agora (${topic.pct > 0 ? '+' : ''}${String(topic.pct).replace('.', ',')}%).`;
  const response = await client.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 1000,
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content: `Escreve em português de Portugal uma mensagem curta (2 a 3 frases) para abrir uma conversa num fórum de pessoas que comparam preços de supermercado em Braga. Usa só estes factos, sem inventar outros: ${facts} Termina com uma pergunta aberta (por exemplo, onde costumam comprar este produto). Sem emojis, sem hashtags, sem nomes de pessoas. Responde só com a mensagem.` }],
  });
  recordSpend(db, response.usage || {}, now);
  if (response.stop_reason === 'refusal') return { posted: false, reason: 'refused' };
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim().slice(0, 1000);
  if (!text) return { posted: false, reason: 'empty answer' };
  const title = `${topic.name}: ${topic.pct > 0 ? '+' : ''}${String(topic.pct).replace('.', ',')}% em ${topic.city} este mês`.slice(0, 100);
  const { lastInsertRowid: id } = db.prepare("INSERT INTO threads (kind, title, is_bot, channel) VALUES ('forum', ?, 1, 'geral')").run(title);
  addPost(db, id, null, `${text}\n\n(Mensagem escrita automaticamente pelo bot do Preços, a partir de: ${facts})`, { isBot: true });
  return { posted: true, thread_id: id, title };
}

module.exports = { findTopic, postWeeklyThread };
