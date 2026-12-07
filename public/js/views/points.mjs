// "Os meus pontos": what you earned, from what, what is still waiting for confirmation, how to earn more, and how far
// you are from Contribuidor de topo. Points are only ever earned for CONFIRMED prices (src/points.js).
import { api, ApiError } from '../api.mjs';
import { formatDay } from '../format.mjs';
import { esc } from './product.mjs';

export const REASONS = {
  saved: 'Preços guardados',
  verified_typed: 'Preço confirmado',
  verified_label_photo: 'Preço com foto da etiqueta',
  verified_receipt: 'Preço de talão',
  first_of_week: 'Primeiro da semana nesta loja',
  mission: 'Missão cumprida',
  store_request: 'Pedido na loja',
};
const reasonLabel = (r) => REASONS[r] || 'Outros';
const pts = (n) => `${n} ${n === 1 ? 'ponto' : 'pontos'}`;

// Progress towards Contribuidor de topo (also used on the Comunidade tab).
export function topProgressHtml(m) {
  if (m.stats) {
    return `<p class="small"><strong>${m.level === 'admin' ? 'Administrador' : 'Contribuidor de topo'}</strong>: vês as estatísticas completas. <a href="#/estatisticas">Ver estatísticas</a></p>`;
  }
  const missing = Math.max(0, m.cutoff - m.points);
  return `<p class="muted small">Os ${Math.round(m.share * 100)} % com mais pontos confirmados nos últimos ${m.days} dias são contribuidores de topo e veem as estatísticas completas dos preços.</p>
    <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${m.cutoff}" aria-valuenow="${m.points}"><i style="width:${Math.min(100, Math.round((m.points / Math.max(1, m.cutoff)) * 100))}%"></i></div>
    <p class="small">${pts(m.points)} confirmados em ${m.days} dias${missing ? `; faltam <strong>${missing}</strong>` : ''}.${m.rank ? ` <span class="muted">${m.rank}.º de ${m.of}</span>` : ''}</p>`;
}

export async function pointsView(el) {
  el.innerHTML = '<section class="card points-page"><h2>Os meus pontos</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.points-page');
  let p;
  try {
    p = await api('points');
  } catch (err) {
    card.innerHTML = `<h2>Os meus pontos</h2><p class="muted">${err instanceof ApiError ? esc(err.message) : 'Sem rede: os pontos aparecem quando houver ligação.'}</p>`;
    return;
  }
  try { localStorage.setItem('pj_points_seen', String(p.confirmed_total)); } catch { /* private mode */ }
  const r = p.rules;
  card.innerHTML = `
    <h2>Os meus pontos</h2>
    <div class="points-total"><strong>${p.total}</strong><span class="muted">${p.total === 1 ? 'ponto' : 'pontos'} · ${p.this_month} este mês</span></div>
    <p class="muted small">${p.saved_total} por guardares preços${p.request_total ? ` · ${p.request_total} de pedidos na loja` : ''} · ${p.confirmed_total} de preços confirmados.<br>Hoje já ganhaste ${p.saved_today} dos ${r.saved_daily_cap} pontos possíveis por guardar preços.</p>

    <div class="top-card inset">${topProgressHtml({ ...p.standing, level: p.level })}</div>

    ${p.pending ? `<p class="pending-note">⏳ <strong>${p.pending}</strong> ${p.pending === 1 ? 'preço teu está' : 'preços teus estão'} à espera de confirmação. Ganhas os pontos quando ${p.pending === 1 ? 'for confirmado' : 'forem confirmados'}: outra pessoa regista o mesmo preço na mesma loja em ${p.pending_days} dias, ou há foto da etiqueta ou talão.</p>` : ''}

    <h3 class="section">Como ganhar pontos</h3>
    <ul class="rows rules">
      <li><span>Guardar um preço <span class="muted small">(logo; até ${r.saved_daily_cap} por dia, uma vez por produto e loja)</span></span><strong>+${r.saved}</strong></li>
      <li><span>Esse preço ser confirmado</span><strong>+${r.typed}</strong></li>
      <li><span>Preço com foto da etiqueta ou talão</span><strong>+${r.label_photo}</strong></li>
      <li><span>Primeiro preço confirmado da semana nessa loja <span class="muted small">(o que traz informação nova)</span></span><strong>+${r.first_of_week}</strong></li>
      <li><span>Missão: um preço que ninguém confirma há mais de 30 dias <a class="small" href="#/comunidade">ver missões</a></span><strong>+${r.mission}</strong></li>
      ${r.store_request ? `<li><span>Pedido na loja: atualizar um produto que te pedimos, antes de saíres da loja</span><strong>+${r.store_request}</strong></li>` : ''}
    </ul>
    <p class="muted small">Para contribuidor de topo e para o prémio do mês só contam os pontos de preços confirmados: inventar preços não compensa. Um preço apagado ou fora do normal perde o seu ponto.</p>

    ${p.by_reason.length ? `<h3 class="section">De onde vêm</h3><ul class="rows">${p.by_reason.map((x) => `
      <li><span>${esc(reasonLabel(x.reason))} <span class="muted small">· ${x.times}×</span></span><strong>${x.points}</strong></li>`).join('')}</ul>` : ''}

    <h3 class="section">Últimos preços confirmados</h3>
    ${p.recent.length ? `<ul class="rows">${p.recent.map((x) => `
      <li><span><strong>${esc(x.name || 'Produto')}</strong>${x.quantity ? ` <span class="muted">${esc(x.quantity)}</span>` : ''}<br>
        <span class="muted small">${esc(x.store)} · ${formatDay(x.day)} · ${x.reasons.map((y) => esc(reasonLabel(y))).join(', ')}</span></span><strong class="plus">+${x.points}</strong></li>`).join('')}</ul>`
      : '<p class="muted">Ainda sem preços confirmados. Quando um preço teu for confirmado, aparece aqui.</p>'}`;
}
