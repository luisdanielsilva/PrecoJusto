import { api, ApiError } from '../api.mjs';
import { go } from '../app.mjs';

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

export async function productView(el, ean) {
  el.innerHTML = `<section class="card product"><p class="muted">A carregar…</p></section>`;
  const card = el.querySelector('.product');
  let product = null;
  let offline = false;
  try {
    ({ product } = await api(`product/${encodeURIComponent(ean)}`));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) { go('#/digitalizar'); return undefined; }
    offline = true;
  }

  const draw = () => {
    const name = product && product.name ? esc(product.name) : 'Produto sem nome';
    const sub = [product && product.brand, product && product.quantity].filter(Boolean).map(esc).join(' · ');
    card.innerHTML = `
      <h2 class="product-name">${name}</h2>
      ${sub ? `<p class="muted sub">${sub}</p>` : ''}
      <p class="muted ean">Código ${esc(ean)}${product && product.name ? ' · <button type="button" class="link fix-name">corrigir nome</button>' : ''}</p>
      ${offline ? '<p class="muted">Sem rede: os detalhes aparecem quando houver ligação.</p>' : ''}
      <div class="name-slot"></div>
      <button type="button" class="save-price">Guardar preço</button>`;
    card.querySelector('.save-price').addEventListener('click', () => go(`#/preco/${encodeURIComponent(ean)}`));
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
  return () => clearTimeout(timer);
}
