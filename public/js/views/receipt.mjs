import { api, ApiError } from '../api.mjs';
import { go, toast } from '../app.mjs';
import { formatPrice, formatDay } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker } from '../store-picker.mjs';
import { capturePhoto } from '../photo-capture.mjs';

// "Ler talão": take the photo; it's read and then gone.
export async function receiptNewView(el) {
  el.innerHTML = `<section class="card"><h2>Ler talão</h2>
    <p class="muted">Fotografa o talão inteiro, direito e com boa luz. A foto é lida e apagada logo a seguir; não guardamos NIF nem dados do cartão.</p>
    <div class="photo-slot"></div><p class="read-msg muted" aria-live="polite"></p></section>`;
  const slot = el.querySelector('.photo-slot');
  const msg = el.querySelector('.read-msg');
  let blob;
  try { blob = await capturePhoto(slot); } catch { msg.textContent = 'Não foi possível abrir a câmara.'; return; }
  if (!blob) { go('#/digitalizar'); return; }
  msg.textContent = 'A ler o talão… (pode demorar uns segundos)';
  const res = await fetch('api/receipt', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin' }).catch(() => null);
  const body = res ? await res.json().catch(() => ({})) : {};
  if (!res || !res.ok) { msg.textContent = body.message || 'Sem rede: tenta de novo.'; msg.classList.add('error'); return; }
  go(`#/talao/${body.receipt_id}`);
}

export async function receiptReviewView(el, id) {
  el.innerHTML = '<section class="card"><h2>Rever talão</h2><p class="muted">A carregar…</p></section>';
  let data;
  try { data = await api(`receipt/${encodeURIComponent(id)}`); } catch { el.innerHTML = '<section class="card"><p class="muted">Talão não encontrado.</p></section>'; return; }
  const { receipt, lines } = data;
  const sum = lines.reduce((s, l) => s + l.price_cents, 0);
  const choice = new Map(lines.map((l) => [l.id, l.ean ? { ean: l.ean, name: 'produto já conhecido' } : null]));
  el.innerHTML = `
    <form class="card receipt-review">
      <h2>Rever talão</h2>
      <p class="muted">${esc(receipt.store_name || receipt.chain || 'Loja')} · ${receipt.day ? formatDay(receipt.day) : 'sem data'}</p>
      <div class="store-slot"></div>
      <label for="rday">Data</label><input id="rday" type="date" value="${esc(receipt.day || '')}">
      <p class="${receipt.total_cents && receipt.total_cents !== sum ? 'error' : 'muted'} small">Soma das linhas ${formatPrice(sum)}${receipt.total_cents ? ` · total do talão ${formatPrice(receipt.total_cents)}${receipt.total_cents !== sum ? ' (diferença: confirma as linhas)' : ' ✓'}` : ''}</p>
      <ul class="rows lines">${lines.map((l) => `
        <li data-id="${l.id}" class="link-row">
          <div class="link-top"><span>${esc(l.text)}${l.quantity && l.quantity !== 1 ? ` <span class="muted">× ${l.quantity}</span>` : ''}</span><strong>${formatPrice(l.price_cents)}</strong></div>
          <div class="pick small">${l.ean ? '<span class="ok">✓ produto conhecido</span> · <button type="button" class="link change">mudar</button>' : '<input class="search" placeholder="Que produto é? (nome ou código)">'}
            <button type="button" class="link ignore">ignorar</button></div>
          <div class="results"></div>
        </li>`).join('')}</ul>
      <button type="submit">Guardar preços</button>
    </form>`;
  const form = el.querySelector('form');
  let store;
  storePicker(form.querySelector('.store-slot')).then((s) => { store = s; });
  form.addEventListener('input', async (e) => {
    if (!e.target.classList.contains('search')) return;
    const li = e.target.closest('li');
    const q = e.target.value.trim();
    const out = li.querySelector('.results');
    if (q.length < 2) { out.innerHTML = ''; return; }
    const { products } = await api(`products/search?q=${encodeURIComponent(q)}`).catch(() => ({ products: [] }));
    out.innerHTML = products.map((p) => `<button type="button" class="store-row pick-product" data-ean="${esc(p.ean)}">${esc(p.name || p.ean)}${p.quantity ? ` · ${esc(p.quantity)}` : ''}</button>`).join('') || '<p class="muted small">Nenhum produto. Digitaliza-o primeiro.</p>';
  });
  form.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const id = Number(li.dataset.id);
    if (e.target.closest('.pick-product')) {
      const b = e.target.closest('.pick-product');
      choice.set(id, { ean: b.dataset.ean, name: b.textContent });
      li.querySelector('.pick').innerHTML = `<span class="ok">✓ ${esc(b.textContent)}</span> · <button type="button" class="link change">mudar</button> <button type="button" class="link ignore">ignorar</button>`;
      li.querySelector('.results').innerHTML = '';
    } else if (e.target.closest('.ignore')) {
      choice.set(id, null);
      li.classList.add('ignored');
      li.querySelector('.pick').innerHTML = '<span class="muted">ignorada</span> · <button type="button" class="link change">mudar</button>';
    } else if (e.target.closest('.change')) {
      li.classList.remove('ignored');
      li.querySelector('.pick').innerHTML = '<input class="search" placeholder="Que produto é? (nome ou código)"> <button type="button" class="link ignore">ignorar</button>';
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!store || !store.value()) { toast('Escolhe a loja.'); return; }
    try {
      const r = await api(`receipt/${encodeURIComponent(id)}/save`, { method: 'POST', body: {
        store_id: store.value(), day: form.querySelector('#rday').value,
        lines: [...choice].map(([lineId, c]) => ({ id: lineId, ean: c ? c.ean : null })) } });
      toast(`${r.saved} preço(s) guardado(s) do talão.`);
      go('#/compras');
    } catch (err) { toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.'); }
  });
}
