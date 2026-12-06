// The weekly email (owner, 2026-12-06): your basket (the products you buy again and again, as on the Cabaz tab), from
// YOUR prices and VERIFIED community prices: what it costs at your latest prices against the target prices (the
// cheapest ever found), where you'd save, and the latest price at each chain. No online prices.
const { formatPrice, formatDay } = require('../../public/js/format.mjs');
const { usualBasket, basketTargets, basketTotals } = require('../basket');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The basket with targets, as the email needs it.
function weeklyBasket(db, userId, { today }) {
  const items = basketTargets(db, userId, usualBasket(db, userId, { today }));
  return { items, totals: basketTotals(items) };
}

// Where the target was found: your own (shop and day) or the community's (chain only).
const where = (t) => (t.source === 'mine' ? `${t.store}, ${formatDay(t.day)}` : `${t.chain} (comunidade)`);
const label = (i) => `${i.name || i.ean}${i.quantity ? ` ${i.quantity}` : ''}`;

// → { subject, text, html } or null when the basket has nothing priced (then nothing is sent).
function buildWeeklyEmail({ name, basket, appUrl, footer = '', unsubscribe = '' }) {
  const priced = (basket && basket.items || []).filter((i) => i.recent);
  if (!priced.length) return null;
  const t = basket.totals;
  const save = priced.filter((i) => i.diff_cents > 0).sort((a, b) => b.diff_cents - a.diff_cents).slice(0, 5);
  const subject = t.diff_cents > 0
    ? `O teu cabaz: podias poupar ${formatPrice(t.diff_cents)} nos ${t.items} produtos`
    : `O teu cabaz esta semana: ${priced.length} ${priced.length === 1 ? 'produto' : 'produtos'} ao melhor preço que conheces`;
  const chainsLine = (i) => i.chains.slice(0, 3).map((c) => `${c.chain} ${formatPrice(c.price_cents)}`).join(' · ');

  const text = [
    `Olá ${name},\n`,
    `O teu cabaz tem ${basket.items.length} ${basket.items.length === 1 ? 'produto' : 'produtos'} que compras com frequência.`,
    t.items ? `Aos teus últimos preços custa ${formatPrice(t.recent_cents)}; ao preço-alvo (o mais barato encontrado) custaria ${formatPrice(t.target_cents)}.` : '',
    save.length ? '\nOnde podes poupar:' : '\nJá pagas o preço-alvo em todos os produtos com preço. Boa!',
    ...save.map((i) => `  ${label(i)}: pagaste ${formatPrice(i.recent.price_cents)}, alvo ${formatPrice(i.target.price_cents)} (${where(i.target)})`),
    '\nO teu cabaz:',
    ...priced.map((i) => `  ${label(i)}: ${formatPrice(i.recent.price_cents)}${i.chains.length ? ` · ${chainsLine(i)}` : ''}`),
    '\nOs teus preços e os preços verificados da comunidade; confirma na prateleira.',
    `Abrir o Preços: ${appUrl}`,
    footer,
    unsubscribe ? `Deixar de receber: ${unsubscribe}` : '',
  ].filter((l) => l !== '').join('\n');

  const row = (left, right, strong) => `<tr><td style="padding:7px 0;border-bottom:1px solid #e6e8e7">${left}</td><td style="padding:7px 0;border-bottom:1px solid #e6e8e7;text-align:right;white-space:nowrap${strong ? ';font-weight:600' : ''}">${right}</td></tr>`;
  const small = (s) => `<br><span style="color:#5f6661;font-size:12px">${s}</span>`;
  const h2 = (s) => `<h2 style="margin:22px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#5f6661">${s}</h2>`;
  const html = `<!doctype html><html lang="pt-PT"><body style="margin:0;background:#f6f7f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1a1a1a">
<div style="max-width:520px;margin:0 auto;padding:24px 18px">
  <p style="margin:0 0 4px;color:#5f6661;font-size:13px">Preços · o teu cabaz esta semana</p>
  <h1 style="margin:0 0 14px;font-size:20px;line-height:1.35">${t.diff_cents > 0 ? `Podias poupar <span style="color:#0b7a3e">${formatPrice(t.diff_cents)}</span> no teu cabaz` : 'O teu cabaz está ao melhor preço que conheces'}</h1>
  ${t.items ? `<table style="width:100%;border-collapse:collapse;font-size:15px">${row('Aos teus últimos preços', formatPrice(t.recent_cents))}${row('Ao preço-alvo', formatPrice(t.target_cents), true)}</table>
  <p style="margin:6px 0 0;color:#5f6661;font-size:12px">Nos ${t.items} produtos com preço. Preço-alvo: o mais barato encontrado de sempre, teu ou da comunidade.</p>` : ''}
  ${save.length ? `${h2('Onde podes poupar')}<table style="width:100%;border-collapse:collapse;font-size:14px">${save.map((i) => row(
    `${esc(label(i))}${small(`pagaste ${formatPrice(i.recent.price_cents)} · alvo em ${esc(where(i.target))}`)}`,
    `${formatPrice(i.target.price_cents)}${small(`<span style="color:#0b7a3e">−${formatPrice(i.diff_cents)}</span>`)}`)).join('')}</table>` : ''}
  ${h2('O teu cabaz')}<table style="width:100%;border-collapse:collapse;font-size:14px">${priced.map((i) => row(
    `${esc(label(i))}${i.chains.length ? small(esc(chainsLine(i))) : ''}`, formatPrice(i.recent.price_cents))).join('')}</table>
  <p style="margin:22px 0 0"><a href="${esc(appUrl)}" style="display:inline-block;background:#0b7a3e;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px">Abrir o Preços</a></p>
  <p style="margin:18px 0 0;color:#5f6661;font-size:12px">Os teus preços e os preços verificados da comunidade; confirma na prateleira. ${footer ? esc(footer) : ''}${unsubscribe ? ` <a href="${esc(unsubscribe)}" style="color:#5f6661">Deixar de receber</a>` : ''}</p>
</div></body></html>`;
  return { subject, text, html };
}

module.exports = { buildWeeklyEmail, weeklyBasket };
