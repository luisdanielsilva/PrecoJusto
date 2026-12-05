import { api, ApiError } from '../api.mjs';
import { go, state } from '../app.mjs';
import { formatPrice, formatDay, todayLisbon } from '../format.mjs';
import { paidStats, trend } from '../stats.mjs';
import { chartModel, renderChart } from '../chart.mjs';
import { productStatsBlock } from './stats.mjs';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function nameForm(product, onSaved) {
  const form = document.createElement('form');
  form.className = 'name-form';
  form.innerHTML = `
    <p class="ask">Não conhecemos este produto. Como se chama?</p>
    <p class="muted hint">Marca e tamanho são opcionais.</p>
    <input name="name" required minlength="2" maxlength="120" placeholder="ex.: Leite meio-gordo" autocomplete="off">
    <div class="two">
      <input name="brand" maxlength="60" placeholder="Marca" autocomplete="off">
      <input name="quantity" maxlength="30" placeholder="Tamanho" autocomplete="off">
    </div>
    <p class="form-msg error" hidden></p>
    <button type="submit">Guardar nome</button>`;
  if (product && product.name) {
    form.querySelector('.ask').textContent = 'Corrigir o nome';
    form.name.value = product.name;
    form.brand.value = product.brand || '';
    form.quantity.value = product.quantity || '';
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.form-msg');
    try {
      const { product: saved } = await api(`product/${encodeURIComponent(product.ean)}/name`, {
        method: 'POST', body: { name: form.name.value, brand: form.brand.value, quantity: form.quantity.value },
      });
      onSaved(saved);
    } catch (err) {
      msg.hidden = false;
      msg.textContent = err instanceof ApiError ? err.message : 'Sem rede. Tenta de novo quando houver ligação.';
    }
  });
  return form;
}

function statsBlock(purchases) {
  const s = paidStats(purchases, todayLisbon());
  if (!s) return '';
  const cell = (label, value, sub) => `<div class="stat"><span class="muted">${label}</span><strong>${value}</strong>${sub ? `<span class="muted">${sub}</span>` : ''}</div>`;
  return `<div class="stats">
    ${cell('Último', formatPrice(s.last.price_cents), formatDay(s.last.day))}
    ${cell('Mais barato', formatPrice(s.lowest.price_cents), formatDay(s.lowest.day))}
    ${s.average_12m ? cell('Média 12 meses', formatPrice(s.average_12m), `${s.count_12m} compra${s.count_12m === 1 ? '' : 's'}`) : ''}
  </div>`;
}

function trendText(online, chain) {
  const t = trend(online, chain, todayLisbon());
  if (t.status === 'ok') {
    const arrow = t.direction === 'up' ? '▲' : t.direction === 'down' ? '▼' : '=';
    return `<span class="trend trend-${t.direction}">${arrow} ${Math.abs(t.pct).toLocaleString('pt-PT')}% vs há 6 meses</span>`;
  }
  if (t.status === 'not_enough_history') return '<span class="trend muted">ainda sem histórico suficiente</span>';
  return '';
}

function linkRow(l, matcherEnabled, gaveUp, online = []) {
  let state;
  if (l.status === 'matched' && l.latest) {
    state = `<strong>${formatPrice(l.latest.price_cents)}</strong>${l.latest.promo ? ' <span class="promo">promoção</span>' : ''}`;
  } else if (l.status === 'matched') state = '<span class="muted">sem preço ainda</span>';
  else if (l.status === 'not_found') state = '<span class="muted">não encontrado</span>';
  else if (!matcherEnabled) state = '<span class="muted">procura automática ainda não ligada</span>';
  else if (gaveUp) state = '<span class="muted">ainda a procurar, volta mais tarde</span>';
  else state = '<span class="muted searching">a procurar…</span>';
  const matched = l.status === 'matched' ? `
    <div class="matched muted">${esc(l.name || '')}${l.size ? ` · ${esc(l.size)}` : ''}
      ${l.url ? ` · <a href="${esc(l.url)}" target="_blank" rel="noopener">ver na loja</a>` : ''}
      · <button type="button" class="link wrong" data-chain="${esc(l.chain)}">Produto errado?</button></div>` : '';
  const tr = l.status === 'matched' && l.latest ? trendText(online, l.chain) : '';
  return `<li data-chain="${esc(l.chain)}" class="link-row"><div class="link-top"><span>${esc(l.chain)}${l.status === 'matched' && l.latest ? ` <span class="muted">· ${formatDay(l.latest.day)}</span>` : ''}</span><span>${state}</span></div>${tr ? `<div class="trend-row">${tr}</div>` : ''}${matched}</li>`;
}

export async function productView(el, ean) {
  let gaveUp = false;
  el.innerHTML = `<section class="card product"><p class="muted">A carregar…</p></section>`;
  const card = el.querySelector('.product');
  let product = null;
  let purchases = [];
  let links = [];
  let online = [];
  let matcherEnabled = false;
  let offline = false;
  try {
    ({ product, purchases = [], links = [], online = [], matcher_enabled: matcherEnabled = false } = await api(`product/${encodeURIComponent(ean)}`));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) { go('#/digitalizar'); return undefined; }
    offline = true;
  }

  const me = state.user && state.user.id;
  const onlyMine = Boolean(me) && purchases.every((x) => x.user_id === me);
  const draw = () => {
    const p = product || {};
    const name = p.name ? esc(p.name) : 'Produto sem nome';
    const sub = [p.brand, p.quantity].filter(Boolean).map(esc).join(' · ');
    const fromOff = p.off_status === 'found';
    card.innerHTML = `
      <div class="product-head">
        ${p.image_url ? `<img class="photo" src="${esc(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="photo placeholder" aria-hidden="true"></div>'}
        <div class="product-text">
          <h2 class="product-name">${name}</h2>
          ${sub ? `<p class="muted sub">${sub}</p>` : ''}
          ${p.nutriscore ? `<span class="nutri nutri-${esc(p.nutriscore.toLowerCase())}" title="Nutri-Score ${esc(p.nutriscore)}">Nutri-Score <b>${esc(p.nutriscore)}</b></span>` : ''}
        </div>
      </div>
      <p class="muted ean">Código ${esc(ean)}${p.name ? ' · <button type="button" class="link fix-name">corrigir nome</button>' : ''}</p>
      ${offline ? '<p class="muted">Sem rede: os detalhes aparecem quando houver ligação.</p>' : ''}
      <div class="name-slot"></div>
      <button type="button" class="save-price">Guardar preço</button>
      <a class="share-deal small" href="#/promocao/${encodeURIComponent(ean)}">Viste uma promoção? Partilha-a</a>
      ${links.length ? `<h3 class="section">Preço online</h3><ul class="rows links">${links.map((l) => linkRow(l, matcherEnabled, gaveUp, online)).join('')}</ul>` : ''}
      <div class="community"></div>
      <div class="full-stats"></div>
      ${statsBlock(purchases)}
      <div class="chart"></div>
      ${purchases.length ? `<h3 class="section">${onlyMine ? 'Os meus preços' : 'O que pagámos'}</h3><ul class="rows history">${purchases.map((x) => `
        <li><span>${formatDay(x.day)} · ${esc(x.store_name)}${onlyMine ? '' : ` · ${esc(x.user_name)}`}</span><strong>${formatPrice(x.price_cents)}</strong></li>`).join('')}</ul>` : ''}
      ${fromOff ? '<p class="credit muted">Dados: <a href="https://world.openfoodfacts.org/product/' + esc(ean) + '" target="_blank" rel="noopener">Open Food Facts</a></p>' : ''}`;
    // The graph shows as soon as there is one price: yours first, then the community's lines when they arrive.
    const chartEl = card.querySelector('.chart');
    const drawChart = (community = [], homeCity) => {
      const model = chartModel(online, purchases, { today: todayLisbon(), community, homeCity });
      chartEl.hidden = !model;
      if (model) renderChart(chartEl, model);
    };
    drawChart();
    // Contribuidores de topo and admins: the full statistics for this product.
    if (state.user && ['top', 'admin', 'household'].includes(state.user.level)) productStatsBlock(card.querySelector('.full-stats'), ean);
    api(`product/${encodeURIComponent(ean)}/community`).then((c) => {
      const box = card.querySelector('.community');
      if (!box) return;
      if (c.series && c.series.length) drawChart(c.series, c.city);
      if (c.teaser) {
        box.innerHTML = c.teaser.prices ? `<h3 class="section">Preços da comunidade</h3><p class="muted small">${c.teaser.prices} preço(s) verificados em ${c.teaser.chains} cadeia(s). ${esc(c.message)}</p>` : '';
      } else if (c.chains && c.chains.length) {
        box.innerHTML = `<h3 class="section">Preços da comunidade · ${esc(c.city)}</h3><ul class="rows">${c.chains.map((x) => `
          <li><span>${esc(x.chain)} <span class="muted small">· semana ${esc(x.latest.week.slice(-2))} · ${x.latest.n} preço(s)</span></span><strong>${formatPrice(x.latest.median_cents)}</strong></li>`).join('')}</ul>
          <p class="muted small">Mediana dos preços verificados (prateleira e talões) desta semana ou da última com dados.</p>`;
      }
    }).catch(() => {});
    const img = card.querySelector('img.photo');
    if (img) img.addEventListener('error', () => { img.replaceWith(Object.assign(document.createElement('div'), { className: 'photo placeholder' })); });
    card.querySelector('.save-price').addEventListener('click', () => go(`#/preco/${encodeURIComponent(ean)}`));
    for (const b of card.querySelectorAll('.wrong')) {
      b.addEventListener('click', async () => {
        const chain = b.dataset.chain;
        if (!confirm(`O produto do ${chain} não é este? Vamos esquecê-lo e apagar os preços online dele.`)) return;
        try {
          await api(`product/${encodeURIComponent(ean)}/link/${encodeURIComponent(chain)}/reject`, { method: 'POST' });
          ({ product, purchases = [], links = [], online = [] } = await api(`product/${encodeURIComponent(ean)}`));
          draw();
        } catch (err) {
          alert(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.');
        }
      });
    }
    const fix = card.querySelector('.fix-name');
    if (fix) fix.addEventListener('click', () => showForm());
  };
  const showForm = () => {
    const slot = card.querySelector('.name-slot');
    if (!slot || slot.firstChild) return;
    slot.append(nameForm(product, (saved) => { product = saved; draw(); }));
  };
  draw();

  // Unknown name: either Open Food Facts said "not found", or its lookup is still running (ask again a few times).
  let timer = null;
  let tries = 0;
  const lookupDone = () => { if (product && !product.name) showForm(); };
  const poll = async () => {
    tries += 1;
    try {
      ({ product } = await api(`product/${encodeURIComponent(ean)}`));
    } catch { lookupDone(); return; }
    if (product.name) { draw(); return; }
    if (product.off_status !== 'unknown' || tries >= 6) { lookupDone(); return; }
    timer = setTimeout(poll, 1500);
  };
  if (product && !product.name) {
    if (product.off_status === 'unknown') timer = setTimeout(poll, 1500);
    else lookupDone();
  }
  // While a chain is still being searched, ask again every 5 s for up to 3 minutes.
  let linkTimer = null;
  const started = Date.now();
  const anyPending = () => links.some((l) => l.status === 'pending');
  const pollLinks = async () => {
    try {
      ({ product, purchases = [], links = [], online = [] } = await api(`product/${encodeURIComponent(ean)}`));
    } catch { /* offline: try again */ }
    if (!anyPending()) { draw(); return; }
    if (Date.now() - started > 3 * 60 * 1000) { gaveUp = true; draw(); return; }
    linkTimer = setTimeout(pollLinks, 5000);
  };
  if (matcherEnabled && anyPending()) linkTimer = setTimeout(pollLinks, 5000);
  return () => { clearTimeout(timer); clearTimeout(linkTimer); };
}
