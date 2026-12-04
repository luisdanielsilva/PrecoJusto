// Receipt photo → store, date, lines and prices (Claude API vision, structured output).
// The photo is only held in memory for the one request and never written anywhere; NIF and card digits are never kept.
const { z } = require('zod');
const { spentThisMonth, recordSpend } = require('./matcher/api');

const MODEL = 'claude-opus-5-5';

const ReceiptSchema = z.object({
  chain: z.string().nullable(),
  store_name: z.string().nullable(),
  date: z.string().nullable(),           // YYYY-MM-DD
  total_cents: z.number().int().nullable(),
  lines: z.array(z.object({ text: z.string(), quantity: z.number().nullable(), price_cents: z.number().int() })),
});

const INSTRUCTIONS = `This is a photo of a Portuguese supermarket receipt. Read it and return:
- chain: the supermarket chain (e.g. Continente, Pingo Doce, Lidl, Aldi, Mercadona, Intermarché, Auchan, Minipreço), or null;
- store_name: the store's name or town as printed, or null;
- date: the purchase date as YYYY-MM-DD, or null;
- total_cents: the total paid in euro cents, or null;
- lines: one entry per product line, in order: the product text exactly as printed, the quantity if printed (else null),
  and the price paid for that line in euro cents (after any line discount shown right under it).
Leave out payment lines, change, VAT summaries, loyalty points and anything that is not a product.
Never include a NIF/contribuinte number, a card number or card digits, or any personal name, anywhere in your answer.`;

// Belt and braces: whatever the model returns, nothing that looks like a NIF or card digits is kept.
function scrub(text) {
  return String(text || '')
    .replace(/\b(?:NIF|NIPC|contribuinte|cart[ãa]o)\b[^\n]*/gi, '')
    .replace(/(?:\d[ -]?){12,19}/g, '')       // card-like numbers
    .replace(/\b\d{9}\b/g, '')                 // 9-digit NIF
    .replace(/\*{2,}\s*\d{2,4}/g, '')          // masked card "**** 1234"
    .replace(/\s{2,}/g, ' ')
    .trim();
}

async function readReceipt(db, userId, jpeg, { client, capUsd = process.env.CLAUDE_MONTHLY_CAP_USD || process.env.MATCHER_MONTHLY_CAP_USD, now = new Date() } = {}) {
  const capMicro = Math.round(Number(capUsd) * 1e6);
  if (!(capMicro > 0)) return { ok: false, message: 'A leitura de talões ainda não está ligada.' };
  if (spentThisMonth(db, now) >= capMicro) return { ok: false, message: 'Limite mensal de leituras atingido. Tenta no próximo mês.' };
  const { zodOutputFormat } = require('@anthropic-ai/sdk/helpers/zod');
  let response;
  try {
    response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: zodOutputFormat(ReceiptSchema) },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
        { type: 'text', text: INSTRUCTIONS },
      ] }],
    });
  } finally {
    jpeg.fill(0); // the photo is dropped right after the request, from memory too
  }
  recordSpend(db, response.usage || {}, now);
  if (response.stop_reason === 'refusal' || !response.parsed_output) return { ok: false, message: 'Não foi possível ler o talão. Tenta outra foto, com boa luz.' };
  const r = response.parsed_output;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : null;
  const lines = r.lines
    .map((l, i) => ({ position: i + 1, text: scrub(l.text).slice(0, 120), quantity: l.quantity, price_cents: l.price_cents }))
    .filter((l) => l.text && Number.isInteger(l.price_cents) && l.price_cents !== 0 && Math.abs(l.price_cents) <= 50000);
  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO receipts (user_id, chain, store_name, day, total_cents) VALUES (?, ?, ?, ?, ?)')
      .run(userId, r.chain ? scrub(r.chain).slice(0, 40) : null, r.store_name ? scrub(r.store_name).slice(0, 80) : null, day, r.total_cents);
    const ins = db.prepare('INSERT INTO receipt_lines (receipt_id, position, text, quantity, price_cents) VALUES (?, ?, ?, ?, ?)');
    for (const l of lines) ins.run(lastInsertRowid, l.position, l.text, l.quantity, l.price_cents);
    return lastInsertRowid;
  })();
  const known = require('./line-map').applyKnownLines(db, id);
  return { ok: true, receipt_id: id, lines: lines.length, known };
}

module.exports = { readReceipt, scrub, ReceiptSchema, INSTRUCTIONS };
