import { api, ApiError } from '../api.mjs';
import { go, state, toast } from '../app.mjs';
import { formatPrice, formatDay, todayLisbon } from '../format.mjs';
import { paidStats, trend } from '../stats.mjs';
import { chartModel, renderChart } from '../chart.mjs';
import { productStatsBlock } from './stats.mjs';
import { capturePhoto, uploadProductPhoto } from '../photo-capture.mjs';
import { parseQuantity, unitPrice, formatUnitPrice, compareToHistory } from '../unit-price.mjs';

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

// The price per kg / litre / unit next to a price, when the size says what it is.
const per = (cents, q) => { const u = unitPrice(cents, q); return u ? formatUnitPrice(u) : ''; };

// Your last price against the ones before it: the cheapest or the dearest you've paid for this product?
export function historyFlag(mine) {
  if (mine.length < 2) return '';
  const [last, ...before] = mine; // newest first
  const c = compareToHistory(last.price_cents, before);
  const where = (p) => `${formatPrice(p.price_cents)} · ${esc(p.store_name)} · ${formatDay(p.day)}`;
  if (c.status === 'lowest') return `<p class="flag good">▼ O último preço é o <strong>mais barato</strong> que já pagaste. Antes, o mais barato: ${where(c.lowest)}.</p>`;
  if (c.status === 'highest') return `<p class="flag bad">▲ O último preço é o <strong>mais caro</strong> que já pagaste. Já pagaste ${where(c.lowest)}.</p>`;
  if (c.status === 'same_lowest' || c.status === 'same') return '<p class="flag good">= O último preço é igual ao mais barato que já pagaste.</p>';
  if (c.status === 'same_highest') return `<p class="flag bad">= O último preço é igual ao mais caro que já pagaste. Já pagaste ${where(c.lowest)}.</p>`;
  return `<p class="flag">O último preço está entre o mais barato (${where(c.lowest)}) e o mais caro (${formatPrice(c.highest.price_cents)}) que já pagaste.</p>`;
}

function statsBlock(purchases, q) {
  const s = paidStats(purchases, todayLisbon());
  if (!s) return '';
  const highest = purchases.reduce((m, p) => (p.price_cents > m.price_cents ? p : m), purchases[0]);
  const cell = (label, cents, day) => `<div class="stat"><span class="muted">${label}</span><strong>${formatPrice(cents)}</strong>${per(cents, q) ? `<span class="unit">${per(cents, q)}</span>` : ''}<span class="muted when">${day}</span></div>`;
  return `<div class="stats">
    ${cell('Último', s.last.price_cents, formatDay(s.last.day))}
    ${purchases.length > 1 ? cell('Mais barato', s.lowest.price_cents, `${esc(s.lowest.store_name)} · ${formatDay(s.lowest.day)}`) : ''}
    ${purchases.length > 1 && highest.price_cents !== s.lowest.price_cents ? cell('Mais caro', highest.price_cents, `${esc(highest.store_name)} · ${formatDay(highest.day)}`) : ''}
  </div>`;
}

// "Preço online" from Open Prices: what people recorded in shops (Portugal first), the latest per shop.
async function openPricesBlock(box, ean, q) {
  box.innerHTML = '<h3 class="section">Preço online</h3><p class="muted small">A procurar no Open Prices… (pode demorar uns segundos)</p>';
  let r;
  try { r = await api(`product/${encodeURIComponent(ean)}/open-prices`, { timeoutMs: 45000 }); } catch (err) {
    if (box.isConnected) box.innerHTML = `<h3 class="section">Preço online</h3><p class="muted small">${err instanceof ApiError ? esc(err.message) : 'Sem rede.'}</p>`;
    return;
  }
  if (!box.isConnected) return;
  const place = (i) => [i.chain !== 'other' ? i.chain : i.store, i.city, i.country && i.country !== 'PT' ? i.country : null].filter(Boolean).map(esc).join(' · ');
  box.innerHTML = `<h3 class="section">Preço online · Open Prices</h3>
    ${r.items.length ? `<ul class="rows open-prices-list">${r.items.map((i) => `<li><span>${place(i)}<br><span class="muted small">${formatDay(i.day)}${i.promo ? ' · <span class="promo">promoção</span>' : ''}</span></span>
      <span class="price-cell"><strong>${formatPrice(i.price_cents)}</strong>${per(i.price_cents, q) ? `<span class="unit">${per(i.price_cents, q)}</span>` : ''}</span></li>`).join('')}</ul>
      <p class="muted small">Preços registados por pessoas nas lojas, no <a href="https://prices.openfoodfacts.org/app/products/${encodeURIComponent(ean)}" target="_blank" rel="noopener">Open Prices</a> (Open Food Facts, ODbL). Confirma na prateleira.</p>`
      : `<p class="muted small">Ainda ninguém registou um preço deste produto no <a href="https://prices.openfoodfacts.org/" target="_blank" rel="noopener">Open Prices</a>, a base de dados aberta de preços.</p>`}`;
}

// Products like this one you bought (same group or brand), by price per kg / litre: is this size or pack a good buy?
async function similarBlock(box, product, q, mine) {
  if (!q || !box) return;
  let r;
  try { r = await api(`product/${encodeURIComponent(product.ean)}/similar`); } catch { return; }
  const rows = r.items.map((x) => ({ ...x, u: unitPrice(x.price_cents, parseQuantity(x.quantity, x.name)) }))
    .filter((x) => x.u && x.u.unit === q.kind);
  if (!rows.length || !box.isConnected) return;
  const self = mine[0] && unitPrice(mine[0].price_cents, q);
  if (self) rows.push({ ean: product.ean, name: product.name, quantity: product.quantity, price_cents: mine[0].price_cents, store_name: mine[0].store_name, u: self, self: true });
  rows.sort((a, b) => a.u.cents - b.u.cents);
  const unit = { kg: 'kg', l: 'litro', un: 'unidade' }[q.kind];
  box.innerHTML = `<h3 class="section">Por ${unit}${r.group ? ` · ${esc(r.group)}` : ''}</h3>
    <ul class="rows per-unit">${rows.map((x, i) => `<li class="${x.self ? 'self' : ''}"><a class="what" href="#/p/${encodeURIComponent(x.ean)}"><span>${i === 0 ? '<span class="best-mark">mais barato</span> ' : ''}${x.self ? '<strong>Este</strong> · ' : ''}${esc(x.name || 'Produto')}${x.quantity ? ` <span class="muted">${esc(x.quantity)}</span>` : ''}<br>
      <span class="muted small">${formatPrice(x.price_cents)} · ${esc(x.store_name)}</span></span></a><strong>${formatUnitPrice(x.u)}</strong></li>`).join('')}</ul>
    <p class="muted small">O teu último preço de cada produto ${r.basis === 'category' ? 'deste grupo' : 'desta marca'}, a dividir pelo tamanho.</p>`;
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
    const q = parseQuantity(p.quantity, p.name);
    const mine = purchases.filter((x) => x.user_id === me); // newest first
    const lastPer = mine[0] ? per(mine[0].price_cents, q) : '';
    const sub = [p.brand, p.quantity].filter(Boolean).map(esc).join(' · ');
    const fromOff = p.off_status === 'found';
    card.innerHTML = `
      <div class="product-head">
        ${p.image_url ? `<img class="photo" src="${esc(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="photo placeholder" aria-hidden="true"></div>'}
        <div class="product-text">
          <h2 class="product-name">${name}</h2>
          ${sub ? `<p class="muted sub">${sub}</p>` : ''}
          ${lastPer ? `<p class="unit-head">${lastPer} <span class="muted small">no último preço</span></p>` : ''}
          ${p.nutriscore ? `<span class="nutri nutri-${esc(p.nutriscore.toLowerCase())}" title="Nutri-Score ${esc(p.nutriscore)}">Nutri-Score <b>${esc(p.nutriscore)}</b></span>` : ''}
        </div>
      </div>
      <p class="muted ean">Código ${esc(ean)}${p.name ? ' · <button type="button" class="link fix-name">corrigir nome</button>' : ''}</p>
      ${offline ? '<p class="muted">Sem rede: os detalhes aparecem quando houver ligação.</p>' : ''}
      <div class="photo-ask"></div>
      <div class="name-slot"></div>
      <button type="button" class="save-price">Guardar preço</button>
      <a class="share-deal small" href="#/promocao/${encodeURIComponent(ean)}">Viste uma promoção? Partilha-a</a>
      ${links.length ? `<h3 class="section">Preço online</h3><ul class="rows links">${links.map((l) => linkRow(l, matcherEnabled, gaveUp, online)).join('')}</ul>` : ''}
      <div class="open-prices"></div>
      <div class="community"></div>
      <div class="full-stats"></div>
      ${mine.length ? `<h3 class="section">${mine.length === 1 ? 'Já compraste este produto' : `Já compraste este produto ${mine.length} vezes`}</h3>` : ''}
      ${historyFlag(mine)}
      ${statsBlock(mine.length ? mine : purchases, q)}
      <div class="similar"></div>
      <div class="chart"></div>
      ${purchases.length ? `<h3 class="section">${onlyMine ? 'Os meus preços' : 'O que pagámos'}</h3><ul class="rows history">${purchases.map((x) => `
        <li><span>${formatDay(x.day)} · ${esc(x.store_name)}${onlyMine ? '' : ` · ${esc(x.user_name)}`}</span><span class="price-cell"><strong>${formatPrice(x.price_cents)}</strong>${per(x.price_cents, q) ? `<span class="unit">${per(x.price_cents, q)}</span>` : ''}</span></li>`).join('')}</ul>` : ''}
      ${fromOff ? '<p class="credit muted">Dados: <a href="https://world.openfoodfacts.org/product/' + esc(ean) + '" target="_blank" rel="noopener">Open Food Facts</a></p>' : ''}`;
    // The graph shows as soon as there is one price: yours first, then the community's lines when they arrive.
    const chartEl = card.querySelector('.chart');
    const drawChart = (community = [], homeCity) => {
      const model = chartModel(online, purchases, { today: todayLisbon(), community, homeCity });
      chartEl.hidden = !model;
      if (model) renderChart(chartEl, model);
    };
    drawChart();
    similarBlock(card.querySelector('.similar'), { ...p, ean }, q, mine);
    if (!offline) openPricesBlock(card.querySelector('.open-prices'), ean, q);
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
    askPhoto();
  };
  // A new product, without a picture and unknown to Open Food Facts: offer to photograph the package. Once per
  // product on this phone ("Agora não" is remembered).
  const NO_KEY = `pj_no_photo_${ean}`;
  const askPhoto = () => {
    const box = card.querySelector('.photo-ask');
    const p = product || {};
    if (!box || offline || p.image_url || p.photo || p.off_status !== 'not_found') return;
    try { if (localStorage.getItem(NO_KEY)) return; } catch { /* private mode */ }
    box.innerHTML = `<div class="card-inset photo-offer">
      <p><strong>Produto novo na base de dados.</strong> Queres tirar uma foto da embalagem?<br>
      <span class="muted small">Ajuda todos a reconhecê-lo. Pode vir a ser partilhada com o Open Food Facts, a base de dados aberta de produtos.</span></p>
      <div class="row-buttons"><button type="button" class="take">📷 Tirar foto</button><button type="button" class="secondary later">Agora não</button></div>
      <div class="shot"></div></div>`;
    box.querySelector('.later').addEventListener('click', () => { try { localStorage.setItem(NO_KEY, '1'); } catch { /* private mode */ } box.innerHTML = ''; });
    box.querySelector('.take').addEventListener('click', async () => {
      box.querySelector('.row-buttons').hidden = true;
      const shot = box.querySelector('.shot');
      let blob;
      try { blob = await capturePhoto(shot, { ready: () => 'A enviar a foto…' }); } catch { shot.innerHTML = '<p class="error small">Não foi possível abrir a câmara.</p>'; return; }
      if (!blob) { box.querySelector('.row-buttons').hidden = false; return; }
      try {
        product = await uploadProductPhoto(ean, blob);
        toast('Foto guardada. Obrigado!');
        draw();
        if (!product.name) showForm();
      } catch (err) {
        shot.innerHTML = `<p class="error small">${esc(err.message)}</p>`;
        box.querySelector('.row-buttons').hidden = false;
      }
    });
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
  const lookupDone = () => { askPhoto(); if (product && !product.name) showForm(); };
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
