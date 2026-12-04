import { api, ApiError } from '../api.mjs';
import { go, toast } from '../app.mjs';
import { formatPrice, formatDay, todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker } from '../store-picker.mjs';
import { parsePrice } from '../money.mjs';

export async function communityView(el) {
  el.innerHTML = '<section class="card deals-card"><h2>Promoções da comunidade</h2><p class="muted">A carregar…</p></section><div class="forum-slot"></div>';
  const card = el.querySelector('.deals-card');
  try {
    const { deals } = await api('deals');
    card.innerHTML = `<h2>Promoções da comunidade</h2>${deals.length ? `<ul class="rows deals">${deals.map((d) => `
      <li class="link-row" data-id="${d.id}"><div class="link-top"><a class="what" href="#/p/${encodeURIComponent(d.ean)}"><strong>${esc(d.product)}</strong>${d.quantity ? ` <span class="muted">${esc(d.quantity)}</span>` : ''}</a><strong>${formatPrice(d.price_cents)}</strong></div>
        <div class="muted small">${esc(d.store)} · até ${formatDay(d.ends)} · por ${esc(d.by)}${d.note ? ` · ${esc(d.note)}` : ''}</div>
        <div class="deal-actions small"><button type="button" class="vote up${d.my_vote === 1 ? ' on' : ''}" data-v="1" aria-label="Boa promoção">▲</button><span class="score">${d.score}</span><button type="button" class="vote down${d.my_vote === -1 ? ' on' : ''}" data-v="-1" aria-label="Não está certa">▼</button></div></li>`).join('')}</ul>` : '<p class="muted">Ainda não há promoções. Partilha uma a partir da página de um produto.</p>'}`;
    card.addEventListener('click', async (e) => {
      const b = e.target.closest('.vote');
      if (!b) return;
      const li = b.closest('li[data-id]');
      const was = b.classList.contains('on');
      try {
        const { score } = await api(`deals/${li.dataset.id}/vote`, { method: 'POST', body: { value: was ? 0 : Number(b.dataset.v) } });
        li.querySelector('.score').textContent = score;
        li.querySelectorAll('.vote').forEach((x) => x.classList.toggle('on', !was && x === b));
      } catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede.'); }
    });
    el.dispatchEvent(new CustomEvent('deals-rendered', { detail: deals, bubbles: true }));
  } catch (err) {
    card.innerHTML = `<h2>Promoções da comunidade</h2><p class="muted">${esc(err instanceof ApiError && err.status === 403 ? err.message : 'Sem rede.')}</p>`;
  }
}

export async function dealFormView(el, ean) {
  const today = todayLisbon();
  const max = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  el.innerHTML = `<form class="card price-form"><h2>Partilhar uma promoção</h2><p class="muted ean">Código ${esc(ean)}</p>
    <div class="store-slot"></div>
    <label for="dprice">Preço em promoção</label><input id="dprice" inputmode="decimal" placeholder="ex.: 5,99">
    <label for="dends">Até quando?</label><input id="dends" type="date" min="${today}" max="${max}" value="${today}">
    <label for="dnote">Nota (opcional)</label><input id="dnote" maxlength="200" placeholder="ex.: só com cartão">
    <button type="submit">Partilhar</button></form>`;
  const form = el.querySelector('form');
  let store;
  storePicker(form.querySelector('.store-slot')).then((s) => { store = s; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = parsePrice(form.querySelector('#dprice').value);
    if (!p.ok) { toast(p.message); return; }
    if (!store || !store.value()) { toast('Escolhe a loja.'); return; }
    try {
      await api('deals', { method: 'POST', body: { ean, store_id: store.value(), price_cents: p.cents, ends: form.querySelector('#dends').value, note: form.querySelector('#dnote').value } });
      toast('Promoção partilhada. Obrigado!');
      go('#/comunidade');
    } catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.'); }
  });
}
