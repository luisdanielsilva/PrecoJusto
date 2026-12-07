import { api } from '../api.mjs';
import { go, toast, state, refreshPoints } from '../app.mjs';
import { parsePrice } from '../money.mjs';
import { formatPrice, formatDay, todayLisbon } from '../format.mjs';
import { esc } from './product.mjs';
import { storePicker, rememberStore } from '../store-picker.mjs';
import { savePurchase } from '../outbox.mjs';
import { prefillFor } from '../prefill.mjs';
import { capturePhoto, uploadPhoto } from '../photo-capture.mjs';
import { takeLabel } from './label.mjs';
import { readPosition, locationBlocked, forgetRefusal, locationExplained, markExplained } from '../geo.mjs';
import { parseQuantity, unitPrice, formatUnitPrice, compareToHistory } from '../unit-price.mjs';
import { loadHere, saveHere, decideStore, chooseHere, PRECISE_M, NEAR_M } from '../here.mjs';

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
      <p class="compare" aria-live="polite" hidden></p>
      <button type="button" class="secondary take-photo">📷 Fotografar a etiqueta (opcional)</button>
      <div class="photo-slot"></div>
      <label for="day">Data</label>
      <input id="day" type="date" value="${today}" max="${today}">
      <p class="form-msg error" hidden></p>
      <button type="submit">Guardar preço</button>
      <button type="button" class="secondary cancel">Cancelar</button>
    </form>`;
  const form = el.querySelector('form');
  // "Corrigir" from the outbox: the refused purchase comes back to this form.
  const fix = (() => { try { return JSON.parse(sessionStorage.getItem('pj_fix')); } catch { return null; } })();
  sessionStorage.removeItem('pj_fix');
  // Not saving after all: nothing is kept (typed price, label photo) and the scanner opens for the next label.
  form.querySelector('.cancel').addEventListener('click', () => go('#/digitalizar'));
  const msg = form.querySelector('.form-msg');
  const showError = (t) => { msg.hidden = false; msg.textContent = t; };

  // The size (for the price per kg / litre / unit) and your earlier prices of this product (cheapest? dearest?).
  let size = null;
  let mine = [];
  const productReady = api(`product/${encodeURIComponent(ean)}`).then((data) => {
    form.querySelector('.product-name').textContent = data.product.name || 'Produto sem nome';
    size = parseQuantity(data.product.quantity, data.product.name);
    mine = (data.purchases || []).filter((x) => state.user && x.user_id === state.user.id);
    form.querySelector('#price').dispatchEvent(new Event('input'));
    return data;
  }).catch(() => { form.querySelector('.product-name').textContent = 'Produto'; return null; });

  let store = null;
  const slot = form.querySelector('.store-slot');
  slot.addEventListener('change', () => { msg.hidden = true; });
  // The store you're in (here.mjs) comes first; the server's "last store in 3 hours" only when the phone knows nothing.
  const here = fix ? null : loadHere();
  const storeReady = storePicker(slot, { preselect: fix && fix.ean === ean ? fix.store_id : here?.store_id, noDefault: Boolean(here) })
    .then((s) => { store = s; return s; });
  storeReady
    .catch(() => { form.querySelector('.store-slot').innerHTML = '<p class="error">Não foi possível carregar as lojas.</p>'; });

  // Location, once per form (#47). The first time, a short explanation before the iPhone's own question.
  const geoBox = form.querySelector('.geo-explain');
  let position = (async () => {
    if (await locationBlocked()) return null;
    if (locationExplained()) return readPosition();
    geoBox.hidden = false;
    return new Promise((resolve) => {
      geoBox.querySelector('.geo-yes').addEventListener('click', () => { markExplained(); geoBox.hidden = true; resolve(readPosition()); });
      geoBox.querySelector('.geo-no').addEventListener('click', () => { markExplained(); geoBox.hidden = true; resolve(null); });
    });
  })();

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

  // The store for this price, worked out here on the phone (#49; here.mjs): the same store while you stay put, the
  // nearest one when you've moved. Nothing about the position is sent anywhere.
  const nearNote = form.querySelector('.near-note');
  const showNote = (html) => {
    nearNote.hidden = false;
    nearNote.innerHTML = html;
    nearNote.querySelector('.change-store')?.addEventListener('click', () => { nearNote.hidden = true; form.querySelector('.store-button').click(); });
  };
  const precise = (pos) => pos && (pos.accuracy == null || pos.accuracy <= PRECISE_M);
  const applyDecision = (pos, picker) => {
    const d = decideStore({ here: loadHere(), pos, stores: picker.stores });
    if (d.here) saveHere(d.here);
    nearStoreId = null;
    if (d.store_id) {
      picker.set(d.store_id);
      if (precise(pos)) nearStoreId = d.store_id;
      const s = picker.stores.find((x) => x.id === d.store_id);
      showNote(`Estás no ${esc(s ? s.name : 'mesmo sítio')}? <button type="button" class="link change-store">Mudar</button>`);
    } else if (d.source === 'none' || d.source === 'kept') {
      picker.clear();
      showNote(`Não conhecemos nenhuma loja a menos de ${NEAR_M} m. <button type="button" class="link change-store">Escolher a loja</button>`);
    } else if (d.source === 'imprecise') {
      picker.clear();
      showNote(`A localização do telemóvel é só aproximada (±${Math.round(pos.accuracy)} m): não chega para saber a loja. Para a loja aparecer sozinha, no iPhone: Definições → Privacidade e segurança → Serviços de localização → Sites do Safari → Localização exata. <button type="button" class="link change-store">Escolher a loja</button>`);
    }
    applyPrefill();
    return d;
  };
  // Picked by hand: that store stays for the next prices too, until you move away.
  slot.addEventListener('change', async () => {
    nearNote.hidden = true;
    chooseHere(store.value(), await position.catch(() => null));
  });
  // No position (not now, refused before, no fix): a button to try again. Tapping it asks the phone afresh, so an
  // earlier "Don't Allow" is never final; if the phone still says no, say where to turn location on.
  const offerRetry = (text = '', button = true) => {
    nearNote.hidden = false;
    nearNote.innerHTML = `${text ? `<span>${esc(text)}</span> ` : ''}${button ? '<button type="button" class="link geo-retry">📍 Usar localização</button>' : ''}`;
    nearNote.querySelector('.geo-retry')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'A procurar…';
      forgetRefusal();
      markExplained();
      geoBox.hidden = true;
      const pos = await readPosition();
      position = Promise.resolve(pos);
      const picker = await storeReady.catch(() => null);
      if (!picker) { nearNote.hidden = true; return; }
      if (!pos) {
        offerRetry(await locationBlocked()
          ? 'A localização está desligada para este site. No iPhone: Definições → Privacidade e segurança → Serviços de localização → Sites do Safari → Durante a utilização.'
          : 'Não foi possível saber onde estás.');
        return;
      }
      applyDecision(pos, picker);
    });
  };
  Promise.all([position, storeReady]).then(([pos, picker]) => {
    if (!picker || fix) return;
    const d = applyDecision(pos, picker);
    if (d.source === 'unknown' && 'geolocation' in navigator) offerRetry();
  }).catch(() => {});

  let photo = null;
  // Came from "Fotografar etiqueta": that photo is this price's label photo, and the price read from it is filled in.
  const label = takeLabel(ean);
  if (label) {
    photo = label.blob;
    form.querySelector('.take-photo').hidden = true;
    form.querySelector('.photo-slot').innerHTML = '<p class="muted small">🏷️ Foto da etiqueta pronta: é enviada com o preço.</p>';
    if (label.price_cents && !(fix && fix.ean === ean)) {
      const input = form.querySelector('#price');
      input.value = (label.price_cents / 100).toFixed(2).replace('.', ',');
      input.insertAdjacentHTML('afterend', '<p class="label-note">🏷️ Preço lido da etiqueta: confirma antes de guardar.</p>');
    }
  }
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
  const compare = form.querySelector('.compare');
  const where = (x) => `${formatPrice(x.price_cents)} · ${esc(x.store_name)} · ${formatDay(x.day)}`;
  priceInput.addEventListener('input', () => {
    const p = parsePrice(priceInput.value);
    const typed = !!priceInput.value.trim();
    const u = p.ok ? unitPrice(p.cents, size) : null;
    preview.textContent = typed ? (p.ok ? `Vai ser guardado: ${formatPrice(p.cents)}${u ? ` · ${formatUnitPrice(u)}` : ''}` : p.message) : '';
    preview.classList.toggle('error', typed && !p.ok);
    // Against what you paid before for this product.
    const c = typed && p.ok ? compareToHistory(p.cents, mine) : null;
    const text = !c || c.status === 'first' ? '' : {
      lowest: `▼ O <strong>mais barato</strong> que já pagaste. Antes: ${where(c.lowest)}.`,
      same_lowest: `= Igual ao mais barato que já pagaste (${where(c.lowest)}).`,
      same: `= Igual ao que já pagaste (${where(c.lowest)}).`,
      between: `Já pagaste menos: ${where(c.lowest)}.`,
      same_highest: `= Igual ao mais caro que já pagaste. Já pagaste menos: ${where(c.lowest)}.`,
      highest: `▲ O <strong>mais caro</strong> que já pagaste. Já pagaste ${where(c.lowest)}.`,
    }[c.status];
    compare.hidden = !text;
    compare.innerHTML = text;
    compare.className = `compare flag ${c && /lowest|^same$/.test(c.status) ? 'good' : c && /highest/.test(c.status) ? 'bad' : ''}`;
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
      // Only invited pro scanners send their position with a label photo, for the inside-the-store check (#120).
      const pos = state.user && state.user.pro ? await position.catch(() => null) : null;
      uploadPhoto(r.purchase.id, photo, pos && { ...pos, at: new Date().toISOString() })
        .then((u) => { if (u && u.duplicate) toast('Esta foto já foi usada: conta como preço escrito.', 4000); })
        .catch(() => toast('A foto não foi enviada.'));
    }
    if (photo && r.status !== 'sent') toast('Sem rede: a foto não foi guardada (só o preço).', 4000);
    if (r.status === 'sent') {
      const got = (r.points || 0) + (r.request_points || 0);
      toast(r.request_points ? `Guardado: ${formatPrice(p.cents)}. +${got} pontos pelo pedido. Obrigado!`
        : r.points ? `Guardado: ${formatPrice(p.cents)}. +${r.points} ponto! Mais pontos quando for confirmado.` : `Guardado: ${formatPrice(p.cents)}. Ganhas pontos quando for confirmado.`, 3500);
      refreshPoints();
    } else toast('Guardado no telemóvel, envia quando houver rede', 4000);
    // A new ask, or one answered: back to the ask, so the next product is one tap away (#234).
    if (r.status === 'sent' && (r.request || r.request_points)) return go('#/pedido');
    go(`#/p/${encodeURIComponent(ean)}`);
  });
  priceInput.focus();
}
