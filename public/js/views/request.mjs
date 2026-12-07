// "Um pedido para ti" (#234): while you're in a store, a few products of your city's basket whose last price there is
// old. Each one you update here before leaving the store earns points. Opened after the first price saved in a store,
// from the notification, and from Digitalizar while the ask is open.
import { api } from '../api.mjs';
import { todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';

const ago = (day) => {
  const d = Math.round((Date.parse(`${todayLisbon()}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86400000);
  return d >= 60 ? `há ${Math.round(d / 30)} meses` : `há ${d} dias`;
};
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });

export async function openAsk() {
  try { return (await api('requests/open')).request; } catch { return null; }
}

export async function requestView(el) {
  el.innerHTML = '<section class="card"><p class="muted">A carregar…</p></section>';
  const r = await openAsk();
  if (!r) {
    el.innerHTML = `<section class="card"><h2>Pedido na loja</h2>
      <p class="muted">Não tens nenhum pedido aberto. Quando guardares um preço dentro de uma loja, podemos pedir-te para atualizares alguns produtos que lá estão sem preço recente.</p>
      <a class="btn" href="#/digitalizar">Digitalizar</a></section>`;
    return;
  }
  const left = r.items.filter((i) => !i.done);
  const earned = (r.items.length - left.length) * r.points_each;
  el.innerHTML = `<section class="card ask">
    <h2>Um pedido para ti</h2>
    <p>Estás no <strong>${esc(r.store)}</strong>. ${r.items.length === 1 ? 'Este produto' : 'Estes produtos'} do cabaz da tua cidade ${r.items.length === 1 ? 'tem' : 'têm'} o último preço aqui há mais de uma semana.</p>
    <p class="muted small">Regista o preço na prateleira antes de saíres da loja (até às ${hhmm(r.expires_at)}): <strong>+${r.points_each} pontos</strong> por produto.</p>
    <ul class="rows ask-items">${r.items.map((i) => `<li class="${i.done ? 'done' : ''}">
      <span><strong>${esc(i.name || i.ean)}</strong>${i.quantity ? ` <span class="muted">${esc(i.quantity)}</span>` : ''}<br>
        <span class="muted small">${i.done ? 'Feito, obrigado!' : `Último preço aqui ${ago(i.last_day)}`}</span></span>
      ${i.done ? `<strong class="plus">+${r.points_each}</strong>` : `<a class="btn small-btn" href="#/preco/${encodeURIComponent(i.ean)}">Registar</a>`}
    </li>`).join('')}</ul>
    ${left.length ? '' : `<p><strong>Pedido completo: +${earned} pontos.</strong> Obrigado por ajudares toda a gente a ver preços atuais.</p>`}
    <a class="btn secondary" href="#/digitalizar">${left.length ? 'Agora não' : 'Voltar'}</a>
  </section>`;
}
