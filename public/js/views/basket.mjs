import { api, ApiError } from '../api.mjs';
import { toast } from '../app.mjs';
import { esc } from './product.mjs';

// "O meu cabaz": what you usually buy. Removing sticks; you can add from recent purchases.
export async function basketView(el) {
  el.innerHTML = '<section class="card basket"><h2>O meu cabaz</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.basket');
  let items;
  let recent;
  try {
    [{ items }, { purchases: recent }] = await Promise.all([api('basket'), api('recent')]);
  } catch {
    card.innerHTML = '<h2>O meu cabaz</h2><p class="muted">Sem rede: o cabaz aparece quando houver ligação.</p>';
    return;
  }
  const draw = () => {
    const inBasket = new Set(items.map((i) => i.ean));
    const addable = [...new Map(recent.filter((p) => !inBasket.has(p.ean)).map((p) => [p.ean, p])).values()].slice(0, 10);
    card.innerHTML = `
      <h2>O meu cabaz</h2>
      <p class="muted">O que compras com frequência (2 vezes ou mais nos últimos 90 dias), mais o que juntares aqui.</p>
      ${items.length ? `<ul class="rows basket-items">${items.map((i) => `
        <li><a class="what" href="#/p/${encodeURIComponent(i.ean)}"><strong>${esc(i.name || 'Produto sem nome')}</strong>${i.quantity ? ` <span class="muted">${esc(i.quantity)}</span>` : ''}<br>
          <span class="muted">${i.source === 'manual' ? 'juntado por ti' : `comprado ${i.times} vezes`}</span></a>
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
      ({ items } = await api(`basket/${encodeURIComponent(b.dataset.ean)}`, { method: 'POST', body: { action } }));
      toast(action === 'add' ? 'Juntado ao cabaz.' : 'Tirado do cabaz.');
      draw();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.');
    }
  });
  draw();
}
