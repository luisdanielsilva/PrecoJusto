// "Estatísticas": the full price statistics for Contribuidores de topo and admins. Only aggregates of verified
// community prices; a single store only shows with enough prices from enough people (the server decides).
import { api, ApiError } from '../api.mjs';
import { formatPrice } from '../format.mjs';
import { esc } from './product.mjs';

// Difference from the usual price, signed and short so it fits on a phone: "−6,7 %", "+4 %", "=".
const pct = (index) => {
  const d = Math.round((index - 100) * 10) / 10;
  if (d === 0) return '=';
  return `${d < 0 ? '−' : '+'}${Math.abs(d).toString().replace('.', ',')} %`;
};
const indexRows = (rows, label) => `<ul class="rows">${rows.map((r, i) => `
  <li><span>${i === 0 ? '<span class="best-mark">mais barato</span> ' : ''}${label(r)} <span class="muted small">· ${r.items} produtos</span></span><span class="diff ${r.index < 100 ? 'good' : r.index > 100 ? 'bad' : ''}">${pct(r.index)}</span></li>`).join('')}</ul>`;
const storeLabel = (r) => `${esc(r.store)} <span class="muted small">${esc(r.chain)} · ${esc(r.city)}</span>`;
const none = (text) => `<p class="muted">${text}</p>`;

// A small line for the weekly price index (first week = 100).
function trendSvg(points) {
  const W = 320; const H = 90; const pad = 6;
  const vs = points.map((p) => p.index);
  const lo = Math.min(...vs, 100) - 1; const hi = Math.max(...vs, 100) + 1;
  const x = (i) => pad + (i / Math.max(1, points.length - 1)) * (W - 2 * pad);
  const y = (v) => pad + (1 - (v - lo) / (hi - lo)) * (H - 2 * pad);
  return `<svg class="trend-line" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução semanal dos preços">
    <line class="base" x1="${pad}" x2="${W - pad}" y1="${y(100).toFixed(1)}" y2="${y(100).toFixed(1)}"/>
    <polyline points="${points.map((p, i) => `${x(i).toFixed(1)},${y(p.index).toFixed(1)}`).join(' ')}"/></svg>`;
}

export async function statsView(el) {
  el.innerHTML = '<section class="card stats-page"><h2>Estatísticas</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.stats-page');
  let s;
  try {
    s = await api('stats/overview');
  } catch (err) {
    card.innerHTML = `<h2>Estatísticas</h2><p class="muted">${err instanceof ApiError ? esc(err.message) : 'Sem rede: as estatísticas aparecem quando houver ligação.'}</p>`;
    return;
  }
  const t = s.thresholds;
  const mover = (m) => `<li><a class="what" href="#/p/${encodeURIComponent(m.ean)}"><strong>${esc(m.name || m.ean)}</strong>${m.quantity ? ` <span class="muted">${esc(m.quantity)}</span>` : ''}<br>
    <span class="muted small">${esc(m.chain)}${m.city !== 'Braga' ? ` · ${esc(m.city)}` : ''} · ${formatPrice(m.from_cents)} → ${formatPrice(m.to_cents)}</span></a>
    <span class="${m.change_pct > 0 ? 'bad' : 'good'}">${m.change_pct > 0 ? '+' : ''}${String(m.change_pct).replace('.', ',')} %</span></li>`;
  const last = s.trend.at(-1);
  card.innerHTML = `
    <h2>Estatísticas</h2>
    <p class="muted small">Só preços verificados da comunidade. Uma loja só aparece com ${t.store_min_prices} preços ou mais de ${t.store_min_people} pessoas ou mais.</p>

    <h3 class="section">Cabaz de cada cidade</h3>
    ${s.city_baskets.length ? s.city_baskets.map((c) => `
      <p class="small"><strong>${esc(c.city)}</strong> <span class="muted">· ${c.items.length} ${c.items.length === 1 ? 'produto' : 'produtos'}${c.priced ? ` · ${formatPrice(c.total_cents)} ao preço habitual (${c.priced} com preço)` : ''}</span></p>
      <ol class="rows city-basket">${c.items.map((i) => `<li><a class="what" href="#/p/${encodeURIComponent(i.ean)}"><strong>${esc(i.name || i.ean)}</strong>${i.quantity ? ` <span class="muted">${esc(i.quantity)}</span>` : ''}<br>
        <span class="muted small">${i.people} pessoas compram com frequência</span></a><strong>${i.median_cents != null ? formatPrice(i.median_cents) : '<span class="muted small">sem preço</span>'}</strong></li>`).join('')}</ol>`).join('')
      + '<p class="muted small">Os produtos que mais pessoas compram 2 vezes ou mais em 90 dias nas lojas de cada cidade. Preço habitual: a mediana dos preços verificados dos últimos 30 dias.</p>'
      : none(`Ainda não há produtos comprados com frequência por ${s.city_min_people} pessoas ou mais.`)}

    <h3 class="section">Lojas mais baratas · últimos 30 dias</h3>
    ${s.stores.length ? indexRows(s.stores, storeLabel) + '<p class="muted small">Diferença face ao preço habitual (a mediana) de cada produto em todas as lojas: − é mais barato.</p>' : none('Ainda não há lojas com preços suficientes para comparar.')}

    <h3 class="section">Para o teu cabaz</h3>
    ${!s.basket_items ? none('O teu cabaz ainda está vazio.') : s.basket_stores.length ? indexRows(s.basket_stores, storeLabel) : none('Ainda não há preços suficientes dos produtos do teu cabaz em várias lojas.')}

    <h3 class="section">Por categoria</h3>
    ${s.categories.length ? `<ul class="rows">${s.categories.map((c) => `<li><span>${esc(c.category)}</span><span class="small">${c.chains.map((x, i) => `${i === 0 ? '<strong>' : ''}${esc(x.chain)} ${Math.round(x.index)}${i === 0 ? '</strong>' : ''}`).join(' · ')}</span></li>`).join('')}</ul>
      <p class="muted small">100 = preço habitual; menos é mais barato.</p>` : none('Ainda não há categorias com preços em duas cadeias ou mais.')}

    <h3 class="section">Esta semana</h3>
    ${s.movers.rises.length || s.movers.drops.length ? `
      ${s.movers.drops.length ? `<p class="small"><strong>Desceram</strong></p><ul class="rows">${s.movers.drops.map(mover).join('')}</ul>` : ''}
      ${s.movers.rises.length ? `<p class="small"><strong>Subiram</strong></p><ul class="rows">${s.movers.rises.map(mover).join('')}</ul>` : ''}` : none('Sem mudanças de preço face à semana anterior.')}

    <h3 class="section">Evolução dos preços</h3>
    ${s.trend.length >= 2 ? `${trendSvg(s.trend)}<p class="small">${last.index > 100 ? 'Mais' : 'Menos'} ${String(Math.abs(Math.round((last.index - 100) * 10) / 10)).replace('.', ',')} % desde a semana ${esc(s.trend[0].week.slice(-2))} <span class="muted">(os mesmos produtos nas mesmas cadeias, semana a semana)</span></p>` : none('Ainda são precisas duas semanas de preços.')}

    <h3 class="section">Sem preço recente</h3>
    ${s.stale.length ? `<ul class="rows">${s.stale.map((x) => `<li><a class="what" href="#/p/${encodeURIComponent(x.ean)}"><strong>${esc(x.name || x.ean)}</strong>${x.quantity ? ` <span class="muted">${esc(x.quantity)}</span>` : ''}<br>
      <span class="muted small">${x.buyers} pessoas compram · ${x.last_verified ? `último verificado ${esc(x.last_verified)}` : 'nunca verificado'}</span></a></li>`).join('')}</ul>
      <p class="muted small">Um preço novo aqui ajuda mais pessoas.</p>` : none('Tudo com preços recentes.')}`;
}

// The full statistics for one product, under the community prices on its page.
export async function productStatsBlock(box, ean) {
  let s;
  try { s = await api(`stats/product/${encodeURIComponent(ean)}`); } catch { return; }
  if (!s.overall || !box.isConnected) return;
  const o = s.overall;
  box.innerHTML = `<h3 class="section">Estatísticas completas · ${Math.round(s.days / 30)} meses</h3>
    <div class="stats">
      <div class="stat"><span class="muted">Mínimo</span><strong>${formatPrice(o.min_cents)}</strong></div>
      <div class="stat"><span class="muted">Mediana</span><strong>${formatPrice(o.median_cents)}</strong></div>
      <div class="stat"><span class="muted">Máximo</span><strong>${formatPrice(o.max_cents)}</strong></div>
    </div>
    <p class="muted small">${o.n} preços verificados de ${o.people} ${o.people === 1 ? 'pessoa' : 'pessoas'}${s.deals ? ` · ${s.deals} ${s.deals === 1 ? 'promoção partilhada' : 'promoções partilhadas'}` : ''}.</p>
    <ul class="rows">${s.chains.map((c) => `<li><span>${esc(c.chain)}${c.city !== 'Braga' ? ` · ${esc(c.city)}` : ''} <span class="muted small">· ${c.n} preços · ${formatPrice(c.min_cents)}–${formatPrice(c.max_cents)}</span></span><strong>${formatPrice(c.median_cents)}</strong></li>`).join('')}</ul>
    ${s.stores.length ? `<p class="small"><strong>Por loja</strong></p><ul class="rows">${s.stores.map((x) => `<li><span>${esc(x.store)} <span class="muted small">· ${x.n} preços</span></span><strong>${formatPrice(x.median_cents)}</strong></li>`).join('')}</ul>` : ''}
    ${s.stores_hidden ? `<p class="muted small">${s.stores_hidden} ${s.stores_hidden === 1 ? 'loja' : 'lojas'} com poucos preços não ${s.stores_hidden === 1 ? 'aparece' : 'aparecem'} à parte.</p>` : ''}`;
}
