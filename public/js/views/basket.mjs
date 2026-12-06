import { api } from '../api.mjs';
import { esc } from './product.mjs';
import { formatPrice, formatDay } from '../format.mjs';

// "O meu cabaz": your 20 most bought products ever (2 or more times), always automatic: over time, your regular basket. Each one has a target
// price, the cheapest ever found (by you, or a verified community price), against the most recent price you paid.
const signed = (cents) => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatPrice(Math.abs(cents))}`;
const pct = (p) => `${p > 0 ? '+' : '−'}${String(Math.abs(p)).replace('.', ',')} %`;

function targetLine(i) {
  if (!i.target) return '';
  const from = i.target.source === 'mine'
    ? `o mais barato que pagaste: ${esc(i.target.store)}, ${formatDay(i.target.day)}`
    : `o mais barato da comunidade: ${esc(i.target.chain)}`;
  return `<span class="muted small">Alvo ${formatPrice(i.target.price_cents)} · ${from}</span>`;
}

// The latest price at each chain (yours or a verified community one), cheapest first: where to buy it.
function chainsLine(i) {
  if (!i.chains || i.chains.length < 2) return '';
  return `<br><span class="small chain-prices">${i.chains.map((c, k) => `${k === 0 ? '<strong>' : ''}${esc(c.chain)} ${formatPrice(c.price_cents)}${k === 0 ? '</strong>' : ''}`).join(' · ')}</span>`;
}

function diffBadge(i) {
  if (i.diff_cents == null) return '';
  if (i.diff_cents === 0) return '<span class="diff-badge good">no alvo</span>';
  return `<span class="diff-badge bad">${signed(i.diff_cents)} · ${pct(i.diff_pct)}</span>`;
}

export async function basketView(el) {
  el.innerHTML = '<section class="card basket"><h2>O meu cabaz</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.basket');
  let items; let spend; let totals;
  try {
    ({ items, spend, totals } = await api('basket'));
  } catch {
    card.innerHTML = '<h2>O meu cabaz</h2><p class="muted">Sem rede: o cabaz aparece quando houver ligação.</p>';
    return;
  }
  card.innerHTML = `
    <h2>O meu cabaz</h2>
    <p class="muted">Os ${items.length >= 20 ? '20 ' : ''}produtos que mais compras desde sempre (2 vezes ou mais): o teu cabaz habitual, e onde estão mais baratos.</p>
    ${totals.items ? `<div class="basket-totals">
      <div><span class="muted small">Aos preços mais recentes</span><strong>${formatPrice(totals.recent_cents)}</strong></div>
      <div><span class="muted small">Ao preço-alvo</span><strong>${formatPrice(totals.target_cents)}</strong></div>
      <div><span class="muted small">Diferença</span><strong class="${totals.diff_cents > 0 ? 'bad' : 'good'}">${signed(totals.diff_cents)}</strong></div>
    </div>
    <p class="muted small">Preço-alvo: o mais barato encontrado de sempre, por ti ou num preço verificado da comunidade. ${totals.at_target} de ${totals.items} ${totals.items === 1 ? 'produto está' : 'produtos estão'} no alvo.</p>` : ''}
    ${spend.spent_cents ? `<div class="spend"><span class="muted">Gasto recorrente</span>
      <strong>${formatPrice(spend.per_month_cents)} <span class="muted small">por mês</span></strong>
      <span class="muted small">${formatPrice(spend.spent_cents)} nestes produtos nos últimos ${spend.days} dias</span></div>` : ''}
    ${items.length ? `<ol class="rows basket-items">${items.map((i) => `
      <li><a class="what" href="#/p/${encodeURIComponent(i.ean)}"><strong>${esc(i.name || 'Produto sem nome')}</strong>${i.quantity ? ` <span class="muted">${esc(i.quantity)}</span>` : ''}<br>
        <span class="muted small">comprado ${i.times} ${i.times === 1 ? 'vez' : 'vezes'}${i.recent ? ` · último ${esc(i.recent.store)}, ${formatDay(i.recent.day)}` : ''}</span><br>
        ${targetLine(i)}${chainsLine(i)}</a>
        <span class="price-cell">${i.recent ? `<strong>${formatPrice(i.recent.price_cents)}</strong>` : ''}${diffBadge(i)}</span></li>`).join('')}</ol>`
      : '<p>Ainda vazio. Um produto entra no cabaz quando o compras duas vezes.</p>'}`;
}
