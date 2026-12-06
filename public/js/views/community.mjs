import { api, ApiError } from '../api.mjs';
import { go, toast } from '../app.mjs';
import { formatPrice, formatDay, todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker } from '../store-picker.mjs';
import { parsePrice } from '../money.mjs';
import { topProgressHtml } from './points.mjs';
import { loadHere } from '../here.mjs';

// Contribuidor de topo: the way in to the full statistics, or how far you are from it.
function topCard(el) {
  api('stats/me').then((m) => {
    const c = document.createElement('section');
    c.className = 'card top-card';
    c.innerHTML = m.stats
      ? `<h2>Estatísticas completas</h2><p class="muted small">${m.level === 'admin' ? 'Como administrador' : 'Como contribuidor de topo'}, vês as lojas mais baratas, preços por loja, subidas e descidas e a evolução dos preços.</p>
        <a class="btn" href="#/estatisticas">Ver estatísticas</a>`
      : `<h2>Contribuidor de topo</h2>${topProgressHtml(m)}<p class="small"><a href="#/pontos">Os meus pontos e como ganhar mais</a></p>`;
    if (el.isConnected) el.prepend(c);
  }).catch(() => {});
}

export async function communityView(el) {
  el.innerHTML = `<section class="card deals-card"><h2>Promoções da comunidade</h2><div class="promo-air"></div>
    <p class="small promo-links"><a href="#/canal/promocoes">Promoções a Decorrer</a> · <a href="#/canal/promocoes?nova">Anunciar uma promoção</a></p>
    <div class="deals-body"><p class="muted">A carregar…</p></div></section>`;
  promoOnAir(el.querySelector('.promo-air'));
  api('missions').then(({ missions, points }) => {
    if (!missions.length) return;
    const m = document.createElement('section');
    m.className = 'card missions';
    m.innerHTML = `<h2>Missões <span class="muted small">+${points} pontos cada</span></h2><p class="muted small">Preços que ninguém confirma há mais de 30 dias.</p>
      <ul class="rows">${missions.slice(0, 8).map((x) => `<li><a class="what" href="#/p/${encodeURIComponent(x.ean)}"><strong>${esc(x.name || x.ean)}</strong>${x.quantity ? ` <span class="muted">${esc(x.quantity)}</span>` : ''}<br>
        <span class="muted small">${esc(x.store)} · último ${formatDay(x.last_checked)}</span></a></li>`).join('')}</ul>`;
    el.insertBefore(m, el.querySelector('.forum'));
  }).catch(() => {});
  forumCard(el);
  topCard(el);
  const card = el.querySelector('.deals-card');
  const body = card.querySelector('.deals-body');
  try {
    const { deals } = await api('deals');
    body.innerHTML = `${deals.length ? `<h3 class="section">Nos produtos</h3>` : ''}${deals.length ? `<ul class="rows deals">${deals.map((d) => `
      <li class="link-row" data-id="${d.id}"><div class="link-top"><a class="what" href="#/p/${encodeURIComponent(d.ean)}"><strong>${esc(d.product)}</strong>${d.quantity ? ` <span class="muted">${esc(d.quantity)}</span>` : ''}</a><strong>${formatPrice(d.price_cents)}</strong></div>
        <div class="muted small">${esc(d.store)} · até ${formatDay(d.ends)} · por ${esc(d.by)}${d.note ? ` · ${esc(d.note)}` : ''}</div>
        <div class="deal-actions small"><button type="button" class="vote up${d.my_vote === 1 ? ' on' : ''}" data-v="1" aria-label="Boa promoção">▲</button><span class="score">${d.score}</span><button type="button" class="link report small" data-kind="deal" data-id="${d.id}" style="order:9;margin-left:auto">denunciar</button><button type="button" class="vote down${d.my_vote === -1 ? ' on' : ''}" data-v="-1" aria-label="Não está certa">▼</button></div></li>`).join('')}</ul>` : '<p class="muted small">Também podes partilhar uma promoção a partir da página de um produto.</p>'}`;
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
    attachDealComments(card);
    el.dispatchEvent(new CustomEvent('deals-rendered', { detail: deals, bubbles: true }));
  } catch (err) {
    body.innerHTML = `<p class="muted small">${esc(err instanceof ApiError && err.status === 403 ? err.message : 'Sem rede.')}</p>`;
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

const multiline = (s) => esc(s).replace(/\n/g, '<br>');
const postHtml = (p) => `<li class="post${p.hidden ? ' hidden-post' : ''}"><div><strong>${esc(p.by)}</strong>${p.is_bot ? ' <span class="bot-label">bot</span>' : ''}${p.hidden ? ' <span class="bot-label">escondido</span>' : ''} <span class="muted small">${formatDay(p.created_at.slice(0, 10))}</span>
  <button type="button" class="link report small" data-kind="post" data-id="${p.id}">denunciar</button></div><div>${multiline(p.body)}</div></li>`;

// "denunciar" anywhere on the community screens.
document.addEventListener('click', async (e) => {
  const b = e.target.closest('.report');
  if (!b) return;
  const reason = prompt('Porquê? (opcional)') ?? null;
  if (reason === null) return;
  try { const r = await api('report', { method: 'POST', body: { kind: b.dataset.kind, id: Number(b.dataset.id), reason } }); toast(r.message); }
  catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede.'); }
});

// Deal comments (#110): opened under each deal.
export function attachDealComments(card) {
  card.querySelectorAll('li[data-id]').forEach((li) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'link comments-toggle'; btn.textContent = 'comentários';
    li.querySelector('.deal-actions').append(btn);
    const box = document.createElement('div');
    box.className = 'comments'; box.hidden = true;
    li.append(box);
    btn.addEventListener('click', async () => {
      box.hidden = !box.hidden;
      if (box.hidden) return;
      const draw = async () => {
        const { comments } = await api(`deals/${li.dataset.id}/comments`).catch(() => ({ comments: [] }));
        box.innerHTML = `<ul class="posts">${comments.map(postHtml).join('')}</ul>
          <form class="reply"><input name="body" maxlength="1000" placeholder="Comentar…" required><button type="submit">Enviar</button></form>`;
        box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try { await api(`deals/${li.dataset.id}/comments`, { method: 'POST', body: { body: e.target.body.value } }); draw(); }
          catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede.'); }
        });
      };
      draw();
    });
  });
}

// The forum (#111), in fixed channels (owner, 2026-12-06).
export async function forumCard(el) {
  const slot = document.createElement('section');
  slot.className = 'card forum';
  el.append(slot);
  let channels = [];
  try { ({ channels } = await api('forum/channels')); } catch { slot.remove(); return; }
  slot.innerHTML = `<h2>Fórum</h2><ul class="rows">${channels.map((c) => `<li><a class="what" href="#/canal/${encodeURIComponent(c.id)}"><strong>${esc(c.name)}</strong><br>
    <span class="muted small">${c.threads} ${c.kind === 'promos' ? (c.threads === 1 ? 'promoção' : 'promoções') : (c.threads === 1 ? 'conversa' : 'conversas')}${c.active_at ? ` · ${formatDay(c.active_at.slice(0, 10))}` : ''}</span></a></li>`).join('')}</ul>`;
}

// The promotion on air now, scrolling across the Promoções da comunidade card; it changes by itself (an hour each,
// or until a newer one, never under a minute: the server keeps the schedule).
const pct = (p) => (p.discount_pct ? ` (−${p.discount_pct} %)` : '');
export function promoLine(p) {
  const price = p.normal_cents && p.promo_cents ? `${formatPrice(p.normal_cents)} → ${formatPrice(p.promo_cents)}${pct(p)}`
    : p.promo_cents ? `${formatPrice(p.promo_cents)}${pct(p)}` : `−${p.discount_pct} %`;
  return [`<strong>${esc(p.product)}</strong>`, p.promo ? esc(p.promo) : null, `<strong>${price}</strong>`, esc(p.store), `por ${esc(p.by)}`].filter(Boolean).join(' · ');
}
async function promoOnAir(box) {
  let shown = null;
  const tick = async () => {
    if (!box.isConnected) return;
    let r = null;
    try { r = await api('promos/now'); } catch { /* offline: keep what's shown */ }
    if (!box.isConnected) return;
    if (r) {
      const id = r.current ? r.current.id : null;
      if (id !== shown) {
        shown = id;
        box.innerHTML = r.current ? `<a class="ticker" href="#/forum/${r.current.id}" aria-label="Promoção a decorrer"><span class="ticker-tag">🔥 Agora</span><span class="ticker-window"><span class="ticker-track">${promoLine(r.current)}</span></span></a>`
          : '<p class="muted small">Nenhuma promoção a decorrer neste momento.</p>';
      }
    }
    const wait = r && r.next_change_at ? Math.min(30000, Math.max(1000, r.next_change_at - Date.now() + 500)) : 30000;
    setTimeout(tick, wait);
  };
  tick();
}

// A channel: its conversations, or (Promoções a Decorrer) its announcements and the form to announce one.
export async function channelView(el, id) {
  const wantNew = location.hash.includes('?nova');
  const channelId = String(id || '').split('?')[0];
  let channels = [];
  let threads = [];
  try {
    [{ channels }, { threads }] = await Promise.all([api('forum/channels'), api(`forum?channel=${encodeURIComponent(channelId)}`)]);
  } catch (err) {
    el.innerHTML = `<section class="card"><p class="muted">${esc(err instanceof ApiError ? err.message : 'Sem rede.')}</p></section>`;
    return;
  }
  const c = channels.find((x) => x.id === channelId);
  if (!c) { el.innerHTML = '<section class="card"><p class="muted">Canal não encontrado.</p></section>'; return; }
  const promos = c.kind === 'promos';
  el.innerHTML = `<section class="card channel"><p><a href="#/comunidade">← Comunidade</a></p><h2>${esc(c.name)}</h2>
    ${c.about ? `<p class="muted small">${esc(c.about)}</p>` : ''}
    <details class="new-thread"${wantNew ? ' open' : ''}><summary>${promos ? 'Anunciar uma promoção' : 'Nova conversa'}</summary>
      ${promos ? `<form class="promo-form stacked-form">
        <label for="pp-product">Produto</label><input id="pp-product" maxlength="80" placeholder="ex.: Azeite Gallo 750 ml" required>
        <div class="store-slot"></div>
        <label for="pp-promo">Promoção <span class="muted small">(opcional)</span></label><input id="pp-promo" maxlength="80" placeholder="ex.: Leve 2, pague 1">
        <div class="two"><div><label for="pp-normal">Preço normal</label><input id="pp-normal" inputmode="decimal" placeholder="8,99"></div>
          <div><label for="pp-price">Em promoção</label><input id="pp-price" inputmode="decimal" placeholder="5,99"></div></div>
        <label for="pp-pct">Ou o desconto, em %</label><input id="pp-pct" inputmode="numeric" maxlength="2" placeholder="ex.: 30">
        <p class="muted small">Depois de publicada, todos a veem nas Promoções da comunidade durante 1 hora, ou até alguém anunciar outra.</p>
        <button type="submit">Anunciar</button></form>`
      : '<form class="reply stacked"><input name="title" maxlength="100" placeholder="Título" required><textarea name="body" maxlength="1000" rows="3" placeholder="Mensagem" required></textarea><button type="submit">Publicar</button></form>'}
    </details>
    ${threads.length ? `<ul class="rows">${threads.map((t) => `<li><a class="what" href="#/forum/${t.id}"><strong>${esc(t.title)}</strong>${t.is_bot ? ' <span class="bot-label">bot</span>' : ''}<br>
      <span class="muted small">${esc(t.by)} · ${formatDay(t.created_at.slice(0, 10))} · ${t.posts} mensagem(ns)</span></a></li>`).join('')}</ul>`
      : `<p class="muted">${promos ? 'Ainda não há promoções anunciadas.' : 'Ainda não há conversas.'}</p>`}</section>`;
  const form = el.querySelector('form');
  if (!promos) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const r = await api('forum', { method: 'POST', body: { channel: channelId, title: e.target.title.value, body: e.target.body.value } }); go(`#/forum/${r.id}`); }
      catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede.'); }
    });
    return;
  }
  let store;
  const here = loadHere();
  storePicker(form.querySelector('.store-slot'), { preselect: here && here.store_id }).then((s) => { store = s; });
  const cents = (v) => { if (!v.trim()) return { ok: true, cents: null }; return parsePrice(v); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const normal = cents(form.querySelector('#pp-normal').value);
    const price = cents(form.querySelector('#pp-price').value);
    if (!normal.ok) { toast(normal.message); return; }
    if (!price.ok) { toast(price.message); return; }
    const pctText = form.querySelector('#pp-pct').value.trim();
    if (!store || !store.value()) { toast('Escolhe a loja.'); return; }
    try {
      const r = await api('forum/promos', { method: 'POST', body: {
        product: form.querySelector('#pp-product').value, store_id: store.value(), promo: form.querySelector('#pp-promo').value,
        normal_cents: normal.cents, promo_cents: price.cents, discount_pct: pctText ? Number(pctText) : null } });
      toast('Promoção anunciada. Obrigado!');
      go(`#/forum/${r.id}`);
    } catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.'); }
  });
}

export async function threadView(el, id) {
  const draw = async () => {
    let data;
    try { data = await api(`forum/${encodeURIComponent(id)}`); } catch { el.innerHTML = '<section class="card"><p class="muted">Conversa não encontrada.</p></section>'; return; }
    const back = data.thread.channel ? `<a href="#/canal/${encodeURIComponent(data.thread.channel)}">← ${esc(data.thread.channel_name)}</a>` : '<a href="#/comunidade">← Comunidade</a>';
    el.innerHTML = `<section class="card"><p>${back}</p>${data.promo ? `<p class="promo-head">${promoLine(data.promo)}</p>` : ''}<h2>${esc(data.thread.title)}${data.thread.is_bot ? ' <span class="bot-label">bot</span>' : ''}</h2>
      <ul class="posts">${data.posts.map(postHtml).join('')}</ul>
      <form class="reply stacked"><textarea name="body" maxlength="1000" rows="3" placeholder="Responder…" required></textarea><button type="submit">Responder</button></form></section>`;
    el.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api(`forum/${encodeURIComponent(id)}`, { method: 'POST', body: { body: e.target.body.value } }); draw(); }
      catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede.'); }
    });
  };
  draw();
}

// Moderation (#112), for the admin only.
export async function moderationView(el) {
  el.innerHTML = '<section class="card"><h2>Moderação</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.card');
  let reports;
  try { ({ reports } = await api('mod/reports')); } catch { card.innerHTML = '<h2>Moderação</h2><p class="muted">Só para administradores.</p>'; return; }
  card.innerHTML = `<h2>Moderação</h2>${reports.length ? `<ul class="rows">${reports.map((r) => `<li><span>${esc(r.kind)} #${r.target_id} · ${r.reports} denúncia(s)<br><span class="muted small">${esc(r.reasons || '')}</span></span>
    <button type="button" class="secondary hide-it" data-kind="${esc(r.kind)}" data-id="${r.target_id}">Esconder</button></li>`).join('')}</ul>` : '<p class="muted">Nada denunciado.</p>'}`;
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('.hide-it');
    if (!b) return;
    await api('mod/hide', { method: 'POST', body: { kind: b.dataset.kind, id: Number(b.dataset.id) } });
    b.closest('li').remove();
    toast('Escondido.');
  });
}
