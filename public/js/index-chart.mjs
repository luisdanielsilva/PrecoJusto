// The basket index chart (#106): one basket icon per chain at its cost on a euro axis, value beside it.
// Tap a basket for its contents and change. Incomplete chains are drawn dashed and labelled, never hidden.
import { chainColorVar, niceTicks } from './chart.mjs';
import { formatPrice } from './format.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const basketPath = 'M-11 -6h22l-3 13a2 2 0 0 1-2 1.6h-12a2 2 0 0 1-2-1.6z M-6 -6l4-7 M6 -6l-4-7';

export function renderIndexChart(el, idx) {
  if (!idx || !idx.chains || !idx.chains.length) { el.innerHTML = '<p class="muted">Ainda não há preços verificados suficientes para o índice.</p>'; return; }
  const W = Math.max(300, el.clientWidth || 340);
  const rowH = 46;
  const m = { l: 92, r: 70, t: 8, b: 26 };
  const H = m.t + m.b + rowH * idx.chains.length;
  const costs = idx.chains.map((c) => c.cost_cents);
  const ticks = niceTicks(Math.min(...costs) * 0.97, Math.max(...costs) * 1.02, 3);
  const lo = ticks[0];
  const hi = ticks.at(-1);
  const x = (v) => m.l + ((v - lo) / Math.max(1, hi - lo)) * (W - m.l - m.r);
  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Custo do cabaz em cada cadeia">
      ${ticks.map((v, ti) => `<line class="grid" x1="${x(v)}" x2="${x(v)}" y1="${m.t}" y2="${H - m.b}"/>${ticks.length <= 4 || ti % 2 === 0 ? `<text class="tick" x="${x(v)}" y="${H - 8}" text-anchor="middle">${formatPrice(v).replace(',00', '')}</text>` : ''}`).join('')}
      ${idx.chains.map((c, i) => {
        const cy = m.t + rowH * i + rowH / 2;
        return `<g class="row" data-i="${i}" tabindex="0" role="button" aria-label="${esc(c.chain)}: ${formatPrice(c.cost_cents)}">
          <rect class="hit" x="0" y="${cy - rowH / 2}" width="${W}" height="${rowH}" fill="transparent"/>
          <text class="name" x="6" y="${cy + 4}">${esc(c.chain)}</text>
          <line class="stem" x1="${m.l}" x2="${x(c.cost_cents)}" y1="${cy}" y2="${cy}"/>
          <path d="${basketPath}" transform="translate(${x(c.cost_cents)} ${cy}) scale(1.15)" class="basket${c.complete ? '' : ' incomplete'}" style="stroke:${chainColorVar(c.chain)};fill:${c.complete ? chainColorVar(c.chain) : 'none'}"/>
          <text class="val" x="${x(c.cost_cents) + 18}" y="${cy + 4}">${formatPrice(c.cost_cents)}${c.complete ? '' : '*'}</text>
        </g>`;
      }).join('')}
    </svg>
    <p class="muted small">${idx.chains.some((c) => !c.complete) ? '* sem preço para todos os produtos este mês (mostrado, não completado). ' : ''}Toca num cabaz para ver o que tem.</p>
    <div class="index-detail"></div>`;
  const detail = el.querySelector('.index-detail');
  const show = (i) => {
    const c = idx.chains[i];
    detail.innerHTML = `<h3 class="section">${esc(c.chain)} · ${formatPrice(c.cost_cents)}${c.change_pct !== null && c.change_pct !== undefined ? ` · ${c.change_pct > 0 ? '▲' : c.change_pct < 0 ? '▼' : '='} ${Math.abs(c.change_pct).toLocaleString('pt-PT')}% vs mês anterior` : ''}</h3>
      <ul class="rows">${(c.contents || []).map((it) => `<li><span>${it.qty > 1 ? `${it.qty} × ` : ''}${esc(it.name)}${it.quantity ? ` <span class="muted">${esc(it.quantity)}</span>` : ''}</span><span>${it.median_cents ? formatPrice(it.median_cents) : '<span class="muted">sem preço</span>'}</span></li>`).join('')}</ul>`;
    el.querySelectorAll('.row').forEach((r) => r.classList.toggle('on', Number(r.dataset.i) === i));
  };
  el.querySelectorAll('.row').forEach((r) => {
    r.addEventListener('click', () => show(Number(r.dataset.i)));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(Number(r.dataset.i)); } });
  });
}
