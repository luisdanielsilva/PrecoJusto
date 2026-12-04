// Price graph: a stepped line per chain (online prices) and dots for paid prices. Plain SVG, no library.
// Colour follows the chain (fixed slots), never its position; text never wears a series colour.

export const CHAIN_SLOTS = ['Continente', 'Pingo Doce', 'Lidl', 'Aldi', 'Mercadona', 'Intermarché', 'Auchan', 'Minipreço'];
export const chainColorVar = (chain) => {
  const i = CHAIN_SLOTS.indexOf(chain);
  return i >= 0 ? `var(--series-${i + 1})` : 'var(--series-other)';
};

const DAY = 86400000;
const t = (day) => Date.parse(`${day}T12:00:00Z`);

// Round, readable price ticks (in cents) covering [min, max].
export function niceTicks(min, max, count = 4) {
  if (min === max) { min = Math.max(0, min - 10); max += 10; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

// A step line: the price holds until the next reading, then jumps.
export function stepPath(points, x, y) {
  if (!points.length) return '';
  let d = `M${x(points[0].t).toFixed(1)},${y(points[0].v).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    d += `H${x(points[i].t).toFixed(1)}V${y(points[i].v).toFixed(1)}`;
  }
  return d;
}

// online: [{chain, day, price_cents, promo}], paid: [{day, price_cents, store_name, user_name}]
export function chartModel(online, paid, { today, months = 12 } = {}) {
  const end = t(today);
  const start = end - months * 30.5 * DAY;
  const inRange = (day) => t(day) >= start && t(day) <= end;
  const chains = [...new Set(online.filter((o) => inRange(o.day)).map((o) => o.chain))]
    .sort((a, b) => (CHAIN_SLOTS.indexOf(a) + 99 * (CHAIN_SLOTS.indexOf(a) < 0)) - (CHAIN_SLOTS.indexOf(b) + 99 * (CHAIN_SLOTS.indexOf(b) < 0)));
  const series = chains.map((chain) => ({
    chain,
    points: online.filter((o) => o.chain === chain && inRange(o.day)).sort((a, b) => a.day.localeCompare(b.day))
      .map((o) => ({ t: t(o.day), v: o.price_cents, day: o.day, promo: !!o.promo })),
  }));
  const dots = paid.filter((p) => inRange(p.day)).map((p) => ({ t: t(p.day), v: p.price_cents, day: p.day, store: p.store_name, who: p.user_name }));
  const values = [...series.flatMap((s) => s.points.map((p) => p.v)), ...dots.map((d) => d.v)];
  if (!values.length) return null;
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const firstT = Math.min(...series.flatMap((s) => s.points.map((p) => p.t)), ...dots.map((d) => d.t));
  return { series, dots, ticks, x0: Math.max(start, firstT - 3 * DAY), x1: end };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const euro = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const shortDay = (ms) => { const d = new Date(ms); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// Renders the chart into `el` (width follows the container). Tap/drag anywhere on it for the values that day.
export function renderChart(el, model) {
  const W = Math.max(280, el.clientWidth || 340);
  const H = 190;
  const m = { l: 44, r: model.series.length ? 78 : 12, t: 10, b: 24 };
  const x = (ms) => m.l + ((ms - model.x0) / Math.max(1, model.x1 - model.x0)) * (W - m.l - m.r);
  const yMin = model.ticks[0];
  const yMax = model.ticks.at(-1);
  const y = (v) => m.t + (1 - (v - yMin) / (yMax - yMin)) * (H - m.t - m.b);

  // month ticks along the bottom
  const months = [];
  const d0 = new Date(model.x0);
  for (let d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); d.getTime() <= model.x1; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.getTime());
  const every = Math.ceil(months.length / 6) || 1;

  // direct labels at line ends, nudged apart so they never collide
  const ends = model.series.filter((s) => s.points.length).map((s) => ({ chain: s.chain, v: s.points.at(-1).v, y: y(s.points.at(-1).v) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;

  const legendEntries = model.series.length + (model.dots.length ? 1 : 0);
  el.innerHTML = `
    <div class="chart-legend"${legendEntries < 2 ? ' hidden' : ''}>${model.series.map((s) => `<span><i class="sw" style="background:${chainColorVar(s.chain)}"></i>${esc(s.chain)} (online)</span>`).join('')}
      ${model.dots.length ? '<span><i class="sw dot"></i>Pago por nós</span>' : ''}</div>
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Gráfico do preço nos últimos 12 meses">
      <g class="grid">${model.ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${m.l - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${euro(v).replace(' €', '')}</text>`).join('')}</g>
      <g class="axis">${months.filter((_, i) => i % every === 0).map((ms) => `<text x="${x(ms).toFixed(1)}" y="${H - 6}" text-anchor="middle">${MONTHS[new Date(ms).getUTCMonth()]}</text>`).join('')}</g>
      ${model.series.map((s) => {
        const pts = s.points.map((p) => ({ t: p.t, v: p.v }));
        if (pts.length) pts.push({ t: model.x1, v: pts.at(-1).v }); // the last price holds until today
        return `<path class="line" d="${stepPath(pts, x, y)}" style="stroke:${chainColorVar(s.chain)}"/>
          ${s.points.filter((p, i) => p.promo && !(i > 0 && s.points[i - 1].promo)).map((p) => `<circle class="promo-mark" cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.5" style="stroke:${chainColorVar(s.chain)}"/>`).join('')}`;
      }).join('')}
      ${model.dots.map((d) => `<circle class="paid" cx="${x(d.t).toFixed(1)}" cy="${y(d.v).toFixed(1)}" r="4.5"/>`).join('')}
      ${ends.map((e) => `<text class="end-label" x="${W - m.r + 6}" y="${(e.y + 4).toFixed(1)}">${esc(e.chain)}</text>`).join('')}
      <line class="cross" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>
      <rect class="hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/>
    </svg>
    <div class="chart-tip muted">Toca no gráfico para ver os preços nesse dia.</div>`;

  const svg = el.querySelector('svg');
  const tip = el.querySelector('.chart-tip');
  const cross = el.querySelector('.cross');
  const valueAt = (pts, ms) => { let v = null; for (const p of pts) { if (p.t <= ms) v = p; else break; } return v; };
  const show = (clientX) => {
    const box = svg.getBoundingClientRect();
    const px = ((clientX - box.left) / box.width) * W;
    const ms = Math.min(model.x1, Math.max(model.x0, model.x0 + ((px - m.l) / (W - m.l - m.r)) * (model.x1 - model.x0)));
    const rows = model.series.map((s) => { const p = valueAt(s.points, ms); return p ? `<div><i class="sw" style="background:${chainColorVar(s.chain)}"></i>${esc(s.chain)} <b>${euro(p.v)}</b>${p.promo ? ' promoção' : ''}</div>` : ''; }).join('');
    const paidNear = model.dots.filter((d) => Math.abs(d.t - ms) < 4 * DAY).map((d) => `<div><i class="sw dot"></i>Pago <b>${euro(d.v)}</b> · ${esc(d.store)} · ${shortDay(d.t)}</div>`).join('');
    cross.setAttribute('x1', x(ms)); cross.setAttribute('x2', x(ms)); cross.setAttribute('visibility', 'visible');
    tip.classList.remove('muted');
    tip.innerHTML = `<strong>${shortDay(ms)}</strong>${rows}${paidNear}`;
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); };
  const hit = el.querySelector('.hit');
  hit.addEventListener('pointerdown', (e) => { show(e.clientX); hit.setPointerCapture?.(e.pointerId); });
  hit.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) show(e.clientX); });
  hit.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  return { show, hide };
}
