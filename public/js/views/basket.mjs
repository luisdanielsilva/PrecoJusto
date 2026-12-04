import { api, ApiError } from '../api.mjs';
import { toast } from '../app.mjs';
import { esc } from './product.mjs';
import { formatPrice } from '../format.mjs';

// "O meu cabaz": what you usually buy, most bought first, and what it costs you per month. Removing sticks; you can
// add from recent purchases.
function costCard(cost) {
  if (!cost || !cost.items) return '';
  const rows = cost.chains.map((c) => {
    const value = c.comparable && cost.common_items
      ? `<strong>${formatPrice(c.common_total_cents)}</strong>`
      : `<span class="muted">não dá para comparar (${c.priced} de ${cost.items})</span>`;
    const best = cost.cheapest && cost.cheapest.chain === c.chain ? ' best' : '';
    const missing = c.missing.length && c.comparable ? `<div class="muted small">sem preço: ${c.missing.map((m) => esc(m.name || m.ean)).join(', ')}</div>` : '';
    return `<li class="link-row${best}"><div class="link-top"><span>${esc(c.chain)}${c.promos ? ` <span class="promo">${c.promos} em promoção</span>` : ''}</span>${value}</div>${missing}</li>`;
  }).join('');
  const headline = cost.cheapest
    ? `<p class="headline">Hoje o teu cabaz está mais barato no <strong>${esc(cost.cheapest.chain)}</strong>: menos ${formatPrice(cost.cheapest.saves_cents)} do que no ${esc(cost.cheapest.vs)}.</p>`
    : '<p class="muted">Ainda não há preços online suficientes para comparar o teu cabaz.</p>';
  const basis = cost.cheapest && cost.common_items < cost.items ? `<p class="muted small">Comparado nos ${cost.common_items} produtos com preço em todas as cadeias.</p>` : '';
  return `<section class="card cost"><h2>Onde é mais barato</h2>${headline}<ul class="rows links">${rows}</ul>${basis}<p class="muted small">${cost.source === 'mixed' ? 'Preços verificados da comunidade (últimos 14 dias) e, onde faltam, preços online de hoje ou ontem.' : 'Preços online de hoje ou ontem.'} Confirma na prateleira.</p></section>`;
}

export async function basketView(el) {
  el.innerHTML = '<section class="card basket"><h2>O meu cabaz</h2><p class="muted">A carregar…</p></section>';
  api('basket/cost').then((cost) => {
    const html = costCard(cost);
    if (html && el.isConnected) el.insertAdjacentHTML('afterbegin', html);
  }).catch(() => {});
  const card = el.querySelector('.basket');
  let items;
  let spend;
  let recent;
  try {
    [{ items, spend }, { purchases: recent }] = await Promise.all([api('basket'), api('recent')]);
  } catch {
    card.innerHTML = '<h2>O meu cabaz</h2><p class="muted">Sem rede: o cabaz aparece quando houver ligação.</p>';
    return;
  }
  const draw = () => {
    const inBasket = new Set(items.map((i) => i.ean));
    const addable = [...new Map(recent.filter((p) => !inBasket.has(p.ean)).map((p) => [p.ean, p])).values()].slice(0, 10);
    card.innerHTML = `
      <h2>O meu cabaz</h2>
      <p class="muted">O que compras com frequência (2 vezes ou mais nos últimos ${spend.days} dias), mais o que juntares aqui.</p>
      ${spend.spent_cents ? `<div class="spend"><span class="muted">Gasto recorrente</span>
        <strong>${formatPrice(spend.per_month_cents)} <span class="muted small">por mês</span></strong>
        <span class="muted small">${formatPrice(spend.spent_cents)} nestes produtos nos últimos ${spend.days} dias</span></div>` : ''}
      ${items.length ? `<ul class="rows basket-items">${items.map((i) => `
        <li><a class="what" href="#/p/${encodeURIComponent(i.ean)}"><strong>${esc(i.name || 'Produto sem nome')}</strong>${i.quantity ? ` <span class="muted">${esc(i.quantity)}</span>` : ''}<br>
          <span class="muted">${[
            i.source === 'manual' && !i.times ? 'juntado por ti' : `comprado ${i.times} ${i.times === 1 ? 'vez' : 'vezes'}`,
            i.last_cents != null ? `último ${formatPrice(i.last_cents)}` : '',
            i.spent_cents ? `total ${formatPrice(i.spent_cents)}` : '',
          ].filter(Boolean).join(' · ')}</span></a>
          <button type="button" class="link remove" data-ean="${esc(i.ean)}">Tirar</button></li>`).join('')}</ul>`
        : '<p>Ainda vazio. Compra algo duas vezes, ou junta abaixo.</p>'}
      ${addable.length ? `<h3 class="section">Juntar das compras recentes</h3><ul class="rows addable">${addable.map((p) => `
        <li><span>${esc(p.product_name || 'Produto sem nome')}${p.quantity ? ` <span class="muted">${esc(p.quantity)}</span>` : ''}</span>
          <button type="button" class="secondary add" data-ean="${esc(p.ean)}">Juntar</button></li>`).join('')}</ul>` : ''}`;
  };
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-ean]');
    if (!b) return;
    const action = b.classList.contains('remove') ? 'remove' : 'add';
    try {
      ({ items, spend } = await api(`basket/${encodeURIComponent(b.dataset.ean)}`, { method: 'POST', body: { action } }));
      toast(action === 'add' ? 'Juntado ao cabaz.' : 'Tirado do cabaz.');
      draw();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.');
    }
  });
  draw();
}
