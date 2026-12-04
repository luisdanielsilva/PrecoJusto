import { api, ApiError } from '../api.mjs';
import { go } from '../app.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function productView(el, ean) {
  el.innerHTML = `<section class="card product"><p class="muted">A carregar…</p></section>`;
  const card = el.querySelector('.product');
  let product = null;
  let offline = false;
  try {
    ({ product } = await api(`product/${encodeURIComponent(ean)}`));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) { go('#/digitalizar'); return; }
    offline = true;
  }
  const name = product && product.name ? esc(product.name) : 'Produto sem nome';
  card.innerHTML = `
    <h2 class="product-name">${name}</h2>
    <p class="muted ean">Código ${esc(ean)}</p>
    ${offline ? '<p class="muted">Sem rede: os detalhes aparecem quando houver ligação.</p>' : ''}
    <button type="button" class="save-price">Guardar preço</button>`;
  card.querySelector('.save-price').addEventListener('click', () => go(`#/preco/${encodeURIComponent(ean)}`));

  // The name comes from Open Food Facts in the background: ask again for a few seconds.
  let timer = null;
  let tries = 0;
  const poll = async () => {
    tries += 1;
    try {
      const { product: p } = await api(`product/${encodeURIComponent(ean)}`);
      if (p.name) card.querySelector('.product-name').textContent = p.name;
      if (p.off_status !== 'unknown' || tries >= 6) return;
    } catch { return; }
    timer = setTimeout(poll, 1500);
  };
  if (product && product.off_status === 'unknown') timer = setTimeout(poll, 1500);
  return () => clearTimeout(timer);
}
