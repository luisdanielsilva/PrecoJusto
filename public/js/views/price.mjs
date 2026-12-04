import { api, ApiError } from '../api.mjs';
import { go, toast } from '../app.mjs';
import { parsePrice } from '../money.mjs';
import { formatPrice, todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker } from '../store-picker.mjs';

export function newClientId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function priceView(el, ean) {
  const today = todayLisbon();
  el.innerHTML = `
    <form class="card price-form" novalidate>
      <h2 class="product-name">…</h2>
      <p class="muted ean">Código ${esc(ean)}</p>
      <div class="store-slot"><p class="muted">A carregar lojas…</p></div>
      <label for="price">Preço pago</label>
      <input id="price" inputmode="decimal" autocomplete="off" placeholder="ex.: 1,05" enterkeyhint="done">
      <p class="preview muted" aria-live="polite"></p>
      <label for="day">Data</label>
      <input id="day" type="date" value="${today}" max="${today}">
      <p class="form-msg error" hidden></p>
      <button type="submit">Guardar preço</button>
    </form>`;
  const form = el.querySelector('form');
  const msg = form.querySelector('.form-msg');
  const showError = (t) => { msg.hidden = false; msg.textContent = t; };

  api(`product/${encodeURIComponent(ean)}`).then(({ product }) => {
    form.querySelector('.product-name').textContent = product.name || 'Produto sem nome';
  }).catch(() => { form.querySelector('.product-name').textContent = 'Produto'; });

  let store = null;
  const slot = form.querySelector('.store-slot');
  slot.addEventListener('change', () => { msg.hidden = true; });
  storePicker(slot).then((s) => { store = s; })
    .catch(() => { form.querySelector('.store-slot').innerHTML = '<p class="error">Não foi possível carregar as lojas.</p>'; });

  const priceInput = form.querySelector('#price');
  const preview = form.querySelector('.preview');
  priceInput.addEventListener('input', () => {
    const p = parsePrice(priceInput.value);
    preview.textContent = priceInput.value.trim() ? (p.ok ? `Vai ser guardado: ${formatPrice(p.cents)}` : p.message) : '';
    preview.classList.toggle('error', !!priceInput.value.trim() && !p.ok);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.hidden = true;
    const p = parsePrice(priceInput.value);
    if (!p.ok) return showError(p.message);
    const storeId = store && store.value();
    if (!storeId) return showError('Escolhe a loja.');
    const day = form.querySelector('#day').value || today;
    if (day > today) return showError('A data não pode ser no futuro.');
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      await api('purchase', { method: 'POST', body: { client_id: newClientId(), ean, store_id: storeId, price_cents: p.cents, day } });
      toast(`Guardado: ${formatPrice(p.cents)}`);
      go(`#/p/${encodeURIComponent(ean)}`);
    } catch (err) {
      button.disabled = false;
      showError(err instanceof ApiError ? err.message : 'Sem rede: não foi guardado. (Guardar sem rede chega no passo 019.)');
    }
  });
  priceInput.focus();
}
