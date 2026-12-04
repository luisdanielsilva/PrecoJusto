import { api } from '../api.mjs';
import { go, toast } from '../app.mjs';
import { parsePrice } from '../money.mjs';
import { formatPrice, todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker, rememberStore } from '../store-picker.mjs';
import { savePurchase } from '../outbox.mjs';
import { prefillFor } from '../prefill.mjs';
import { capturePhoto, uploadPhoto } from '../photo-capture.mjs';
import { readPosition, locationRefused, locationExplained, markExplained, nearestStore } from '../geo.mjs';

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
      <div class="geo-explain card-inset" hidden>
        <p><strong>Saber em que loja estás?</strong><br>
        <span class="muted">Usamos a localização só para escolher a loja. Fica no telemóvel: nunca é enviada.</span></p>
        <div class="row-buttons"><button type="button" class="geo-yes">Usar localização</button><button type="button" class="secondary geo-no">Agora não</button></div>
      </div>
      <div class="store-slot"><p class="muted">A carregar lojas…</p></div>
      <p class="near-note muted" hidden></p>
      <label for="price">Preço pago</label>
      <input id="price" inputmode="decimal" autocomplete="off" placeholder="ex.: 1,05" enterkeyhint="done">
      <p class="prefill-note" hidden></p>
      <p class="preview muted" aria-live="polite"></p>
      <button type="button" class="secondary take-photo">📷 Fotografar a etiqueta (opcional)</button>
      <div class="photo-slot"></div>
      <label for="day">Data</label>
      <input id="day" type="date" value="${today}" max="${today}">
      <p class="form-msg error" hidden></p>
      <button type="submit">Guardar preço</button>
    </form>`;
  const form = el.querySelector('form');
  // "Corrigir" from the outbox: the refused purchase comes back to this form.
  const fix = (() => { try { return JSON.parse(sessionStorage.getItem('pj_fix')); } catch { return null; } })();
  sessionStorage.removeItem('pj_fix');
  const msg = form.querySelector('.form-msg');
  const showError = (t) => { msg.hidden = false; msg.textContent = t; };

  const productReady = api(`product/${encodeURIComponent(ean)}`).then((data) => {
    form.querySelector('.product-name').textContent = data.product.name || 'Produto sem nome';
    return data;
  }).catch(() => { form.querySelector('.product-name').textContent = 'Produto'; return null; });

  let store = null;
  const slot = form.querySelector('.store-slot');
  slot.addEventListener('change', () => { msg.hidden = true; });
  const storeReady = storePicker(slot, { preselect: fix && fix.ean === ean ? fix.store_id : undefined }).then((s) => { store = s; return s; });
  storeReady
    .catch(() => { form.querySelector('.store-slot').innerHTML = '<p class="error">Não foi possível carregar as lojas.</p>'; });

  // Location, once per form (#47). The first time, a short explanation before the iPhone's own question.
  const geoBox = form.querySelector('.geo-explain');
  const position = new Promise((resolve) => {
    if (!('geolocation' in navigator) || locationRefused()) { resolve(null); return; }
    if (locationExplained()) { readPosition().then(resolve); return; }
    geoBox.hidden = false;
    geoBox.querySelector('.geo-yes').addEventListener('click', () => { markExplained(); geoBox.hidden = true; readPosition().then(resolve); });
    geoBox.querySelector('.geo-no').addEventListener('click', () => { markExplained(); geoBox.hidden = true; resolve(null); });
  });
  form.position = position;

  // Prefill with the online price of the chain you're in (#50): same chain, today or yesterday, clearly labelled.
  let prefilledText = null;
  let nearStoreId = null; // set when the store came from the phone's location (#49): the price was saved inside it
  const applyPrefill = async () => {
    const [data, picker] = await Promise.all([productReady, storeReady.catch(() => null)]);
    if (!data || !picker || fix) return;
    const s = picker.stores.find((x) => x.id === picker.value());
    const note = form.querySelector('.prefill-note');
    const p = s && prefillFor(data.links, s.chain, today);
    const input = form.querySelector('#price');
    if (!p) {
      if (prefilledText !== null && input.value === prefilledText) input.value = '';
      prefilledText = null;
      note.hidden = true;
      input.dispatchEvent(new Event('input'));
      return;
    }
    if (input.value && input.value !== prefilledText) return; // never overwrite what the person typed
    prefilledText = (p.price_cents / 100).toFixed(2).replace('.', ',');
    input.value = prefilledText;
    input.dispatchEvent(new Event('input'));
    note.hidden = false;
    note.textContent = `Preço online ${p.chain} ${p.day === today ? 'hoje' : 'ontem'}${p.promo ? ' (promoção)' : ''}: confirma na prateleira.`;
  };
  form.querySelector('.store-slot').addEventListener('change', applyPrefill);
  storeReady.then(applyPrefill).catch(() => {});

  // Nearest store within 200 m, worked out here on the phone (#49). Nothing about the position is sent anywhere.
  Promise.all([position, storeReady]).then(([pos, picker]) => {
    if (!pos || !picker || fix) return;
    const near = nearestStore(picker.stores, pos, 200);
    if (!near) return;
    picker.set(near.store.id);
    nearStoreId = near.store.id;
    applyPrefill();
    const note = form.querySelector('.near-note');
    note.hidden = false;
    note.innerHTML = `Estás no ${esc(near.store.name)}? <button type="button" class="link change-store">Mudar</button>`;
    note.querySelector('.change-store').addEventListener('click', () => { note.hidden = true; form.querySelector('.store-button').click(); });
  }).catch(() => {});

  let photo = null;
  form.querySelector('.take-photo').addEventListener('click', async (e) => {
    e.target.hidden = true;
    try { photo = await capturePhoto(form.querySelector('.photo-slot')); } catch { form.querySelector('.photo-slot').innerHTML = '<p class="error small">Não foi possível abrir a câmara.</p>'; }
    if (!photo) e.target.hidden = false;
  });

  const priceInput = form.querySelector('#price');
  if (fix && fix.ean === ean) {
    priceInput.value = (fix.price_cents / 100).toFixed(2).replace('.', ',');
    form.querySelector('#day').value = fix.day;
  }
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
    const prefill_accepted = prefilledText === null ? undefined : priceInput.value.trim() === prefilledText;
    const in_store = Boolean(nearStoreId && nearStoreId === storeId && day === today);
    const r = await savePurchase({ client_id: newClientId(), ean, store_id: storeId, price_cents: p.cents, day, prefill_accepted, in_store });
    if (r.status === 'rejected') { button.disabled = false; showError(r.message); return; }
    rememberStore(storeId);
    if (photo && r.status === 'sent') {
      const pos = await form.position.catch(() => null);
      uploadPhoto(r.purchase.id, photo, pos && { ...pos, at: new Date().toISOString() })
        .then((u) => { if (u && u.duplicate) toast('Esta foto já foi usada: conta como preço escrito.', 4000); })
        .catch(() => toast('A foto não foi enviada.'));
    }
    if (photo && r.status !== 'sent') toast('Sem rede: a foto não foi guardada (só o preço).', 4000);
    toast(r.status === 'sent' ? `Guardado: ${formatPrice(p.cents)}` : 'Guardado no telemóvel, envia quando houver rede', r.status === 'sent' ? 2500 : 4000);
    go(`#/p/${encodeURIComponent(ean)}`);
  });
  priceInput.focus();
}
