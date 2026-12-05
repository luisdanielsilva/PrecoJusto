import { api, ApiError } from '../api.mjs';
import { go, toast } from '../app.mjs';
import { formatPrice, formatDay, todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker } from '../store-picker.mjs';
import { parsePrice } from '../money.mjs';

// Contribuidor de topo: the way in to the full statistics, or how far you are from it.
function topCard(el) {
  api('stats/me').then((m) => {
    const c = document.createElement('section');
    c.className = 'card top-card';
    if (m.stats) {
      c.innerHTML = `<h2>Estatísticas completas</h2><p class="muted small">${m.level === 'admin' ? 'Como administrador' : 'Como contribuidor de topo'}, vês as lojas mais baratas, preços por loja, subidas e descidas e a evolução dos preços.</p>
        <a class="btn" href="#/estatisticas">Ver estatísticas</a>`;
    } else {
      const share = Math.round(m.share * 100);
      const missing = Math.max(0, m.cutoff - m.points);
      c.innerHTML = `<h2>Contribuidor de topo</h2>
        <p class="muted small">Os ${share} % com mais pontos verificados nos últimos ${m.days} dias veem as estatísticas completas dos preços.</p>
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${m.cutoff}" aria-valuenow="${m.points}"><i style="width:${Math.min(100, Math.round((m.points / Math.max(1, m.cutoff)) * 100))}%"></i></div>
        <p class="small">Tens <strong>${m.points}</strong> ${m.points === 1 ? 'ponto' : 'pontos'}${missing ? `; faltam <strong>${missing}</strong>` : ''}.${m.rank ? ` <span class="muted">${m.rank}.º de ${m.of}</span>` : ''}</p>`;
    }
    if (el.isConnected) el.prepend(c);
  }).catch(() => {});
}

export async function communityView(el) {
  el.innerHTML = '<section class="card deals-card"><h2>Promoções da comunidade</h2><p class="muted">A carregar…</p></section>';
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
  try {
    const { deals } = await api('deals');
    card.innerHTML = `<h2>Promoções da comunidade</h2>${deals.length ? `<ul class="rows deals">${deals.map((d) => `
      <li class="link-row" data-id="${d.id}"><div class="link-top"><a class="what" href="#/p/${encodeURIComponent(d.ean)}"><strong>${esc(d.product)}</strong>${d.quantity ? ` <span class="muted">${esc(d.quantity)}</span>` : ''}</a><strong>${formatPrice(d.price_cents)}</strong></div>
        <div class="muted small">${esc(d.store)} · até ${formatDay(d.ends)} · por ${esc(d.by)}${d.note ? ` · ${esc(d.note)}` : ''}</div>
        <div class="deal-actions small"><button type="button" class="vote up${d.my_vote === 1 ? ' on' : ''}" data-v="1" aria-label="Boa promoção">▲</button><span class="score">${d.score}</span><button type="button" class="link report small" data-kind="deal" data-id="${d.id}" style="order:9;margin-left:auto">denunciar</button><button type="button" class="vote down${d.my_vote === -1 ? ' on' : ''}" data-v="-1" aria-label="Não está certa">▼</button></div></li>`).join('')}</ul>` : '<p class="muted">Ainda não há promoções. Partilha uma a partir da página de um produto.</p>'}`;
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

// The general forum (#111).
export async function forumCard(el) {
  const slot = document.createElement('section');
  slot.className = 'card forum';
  el.append(slot);
  let threads = [];
  try { ({ threads } = await api('forum')); } catch { slot.remove(); return; }
  slot.innerHTML = `<h2>Fórum</h2>
    ${threads.length ? `<ul class="rows">${threads.map((t) => `<li><a class="what" href="#/forum/${t.id}"><strong>${esc(t.title)}</strong>${t.is_bot ? ' <span class="bot-label">bot</span>' : ''}<br>
      <span class="muted small">${esc(t.by)} · ${t.posts} mensagem(ns)</span></a></li>`).join('')}</ul>` : '<p class="muted">Ainda não há conversas.</p>'}
    <details class="new-thread"><summary>Nova conversa</summary>
      <form class="reply stacked"><input name="title" maxlength="100" placeholder="Título" required><textarea name="body" maxlength="1000" rows="3" placeholder="Mensagem" required></textarea><button type="submit">Publicar</button></form></details>`;
  slot.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const { id } = await api('forum', { method: 'POST', body: { title: e.target.title.value, body: e.target.body.value } }); go(`#/forum/${id}`); }
    catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede.'); }
  });
}

export async function threadView(el, id) {
  const draw = async () => {
    let data;
    try { data = await api(`forum/${encodeURIComponent(id)}`); } catch { el.innerHTML = '<section class="card"><p class="muted">Conversa não encontrada.</p></section>'; return; }
    el.innerHTML = `<section class="card"><p><a href="#/comunidade">← Comunidade</a></p><h2>${esc(data.thread.title)}${data.thread.is_bot ? ' <span class="bot-label">bot</span>' : ''}</h2>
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
