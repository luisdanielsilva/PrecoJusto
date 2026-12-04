// The weekly email: where your usual basket is cheapest this week. Same restrained style as the
// portfolio tracker's approved digest: a headline with the concrete payoff, rows that carry the numbers, a short footer.
const { formatPrice } = require('../../public/js/format.mjs');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// → { subject, text, html } or null when no chain can be compared (then nothing is sent).
function buildWeeklyEmail({ name, cost, appUrl, footer = '', unsubscribe = '' }) {
  if (!cost || !cost.cheapest) return null;
  const { chain, saves_cents: saves, vs } = cost.cheapest;
  const compared = cost.chains.filter((c) => c.comparable).sort((a, b) => a.common_total_cents - b.common_total_cents);
  const diffs = cost.per_item
    .map((i) => ({ ...i, gap: (i.prices[vs] ?? 0) - (i.prices[chain] ?? 0) }))
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, 3).filter((i) => i.gap !== 0);
  const missing = cost.chains.flatMap((c) => (c.comparable ? c.missing.map((m) => `${m.name || m.ean} (${c.chain})`) : []));
  const subject = `O teu cabaz esta semana: ${formatPrice(saves)} mais barato no ${chain}`;

  const text = [
    `Olá ${name},`, '\u0000',
    `Esta semana o teu cabaz habitual está mais barato no ${chain}: ${formatPrice(saves)} a menos do que no ${vs}.`, '\u0000',
    ...compared.map((c) => `  ${c.chain.padEnd(12)} ${formatPrice(c.common_total_cents)}${c.promos ? `  (${c.promos} em promoção)` : ''}`),
    cost.common_items < cost.items ? `  (comparado nos ${cost.common_items} de ${cost.items} produtos com preço em todas as cadeias)` : '',
    diffs.length ? '\nOnde a diferença é maior:' : '',
    ...diffs.map((i) => `  ${i.name}: ${formatPrice(Math.abs(i.gap))} mais barato no ${i.gap > 0 ? chain : vs} (${chain} ${formatPrice(i.prices[chain])}, ${vs} ${formatPrice(i.prices[vs])})`),
    missing.length ? `\nSem preço online: ${missing.join(', ')}.` : '',
    '\nPreços online de hoje ou ontem; confirma na prateleira.',
    `Abrir o Preços: ${appUrl}`,
    footer,
    unsubscribe ? `Deixar de receber: ${unsubscribe}` : '',
  ].filter((l) => l !== '').join('\n').replace(/\u0000/g, '');

  const row = (cells, strong) => `<tr>${cells.map((c, k) => `<td style="padding:6px 0;${k ? 'text-align:right;' : ''}${strong ? 'font-weight:600;' : ''}border-bottom:1px solid #e6e8e7">${c}</td>`).join('')}</tr>`;
  const html = `<!doctype html><html lang="pt-PT"><body style="margin:0;background:#f6f7f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1a1a1a">
<div style="max-width:520px;margin:0 auto;padding:24px 18px">
  <p style="margin:0 0 4px;color:#5f6661;font-size:13px">Preços · o teu cabaz esta semana</p>
  <h1 style="margin:0 0 16px;font-size:20px;line-height:1.35">Mais barato no ${esc(chain)}: <span style="color:#0b7a3e">${formatPrice(saves)} a menos</span> do que no ${esc(vs)}</h1>
  <table style="width:100%;border-collapse:collapse;font-size:15px">${compared.map((c, k) => row([`${esc(c.chain)}${c.promos ? ` <span style="color:#a3261a;font-size:12px">${c.promos} em promoção</span>` : ''}`, formatPrice(c.common_total_cents)], k === 0)).join('')}</table>
  ${cost.common_items < cost.items ? `<p style="margin:6px 0 0;color:#5f6661;font-size:12px">Comparado nos ${cost.common_items} de ${cost.items} produtos com preço em todas as cadeias.</p>` : ''}
  ${diffs.length ? `<h2 style="margin:22px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#5f6661">Onde a diferença é maior</h2>
  <table style="width:100%;border-collapse:collapse;font-size:14px">${diffs.map((i) => row([
    `${esc(i.name)}<br><span style="color:#5f6661;font-size:12px">${esc(chain)} ${formatPrice(i.prices[chain])} · ${esc(vs)} ${formatPrice(i.prices[vs])}</span>`,
    `<span style="white-space:nowrap">−${formatPrice(Math.abs(i.gap))}</span><br><span style="color:#5f6661;font-size:12px;white-space:nowrap">no ${esc(i.gap > 0 ? chain : vs)}</span>`])).join('')}</table>` : ''}
  ${missing.length ? `<p style="margin:14px 0 0;color:#5f6661;font-size:13px">Sem preço online: ${missing.map(esc).join(', ')}.</p>` : ''}
  <p style="margin:22px 0 0"><a href="${esc(appUrl)}" style="display:inline-block;background:#0b7a3e;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px">Abrir o Preços</a></p>
  <p style="margin:18px 0 0;color:#5f6661;font-size:12px">Preços online de hoje ou ontem; confirma na prateleira. ${footer ? esc(footer) : ''}${unsubscribe ? ` <a href="${esc(unsubscribe)}" style="color:#5f6661">Deixar de receber</a>` : ''}</p>
</div></body></html>`;
  return { subject, text, html };
}

module.exports = { buildWeeklyEmail };
