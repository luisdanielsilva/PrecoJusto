// "Fotografar etiqueta": a photo of the shelf label instead of scanning the product. The barcode is read from the
// photo on the phone; the AI on the server (Grok) reads the barcode, the price and the product when it's on.
// Then the price form opens with the photo attached (it becomes the price's label photo) and the price filled in.
import { api, ApiError } from '../api.mjs';
import { go } from '../app.mjs';
import { capturePhoto } from '../photo-capture.mjs';
import { decodeImage } from '../scanner.mjs';
import { normalise } from '../barcode.mjs';
import { esc } from './product.mjs';
import { fitToScreen } from '../fit.mjs';
import { formatPrice } from '../format.mjs';

// The photo and what was read, handed to the price form (same page, so it stays in memory).
let handoff = null;
export function takeLabel(ean) {
  const h = handoff && handoff.ean === ean ? handoff : null;
  handoff = null;
  return h;
}

async function serverRead(blob) {
  try {
    const res = await fetch('api/label/read', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin' });
    return res.ok ? await res.json() : null;
  } catch { return null; } // offline: the barcode read here is enough
}

export async function labelView(el) {
  el.innerHTML = `<section class="card label-scan label-fit"><h2>Fotografar etiqueta</h2>
    <p class="small">Fotografa a etiqueta inteira, com o código de barras e o preço bem visíveis.</p>
    <p class="muted small label-why">Usamos o que a etiqueta diz para completar os produtos que adicionaste: nome, preço e tamanho (unidades, litros ou quilos).</p>
    <div class="photo-slot"></div><p class="read-msg" aria-live="polite"></p><div class="after"></div></section>`;
  fitToScreen(el.querySelector('.label-fit'));
  const slot = el.querySelector('.photo-slot');
  const msg = el.querySelector('.read-msg');
  const after = el.querySelector('.after');
  let blob;
  try { blob = await capturePhoto(slot, { ready: () => 'A ler a etiqueta…' }); } catch { msg.textContent = 'Não foi possível abrir a câmara.'; return; }
  if (!blob) { go('#/digitalizar'); return; }
  const [local, server] = await Promise.all([decodeImage(blob).catch(() => null), serverRead(blob)]);
  const fromPhone = local ? normalise(local) : null;
  const ean = (fromPhone && fromPhone.ok && fromPhone.ean) || (server && server.ean) || null;
  const price = server && server.price_cents ? server.price_cents : null;
  if (!ean) {
    slot.innerHTML = '';
    msg.innerHTML = `<span class="error">Não consegui ler o código de barras da etiqueta.</span>${price ? ` <span class="muted">Preço lido: ${formatPrice(price)}.</span>` : ''}`;
    after.innerHTML = '<div class="row-buttons"><button type="button" class="again">Tirar outra foto</button><a class="btn secondary" href="#/digitalizar">Ler o código do produto</a></div>';
    after.querySelector('.again').addEventListener('click', () => labelView(el));
    return;
  }
  slot.innerHTML = '';
  msg.innerHTML = `Código <strong>${esc(ean)}</strong>${price ? ` · preço ${formatPrice(price)}` : ''}`;
  const label = server && (server.name || server.brand || server.quantity || server.category)
    ? { name: server.name, brand: server.brand, quantity: server.quantity, category: server.category } : undefined;
  try { await api('scan', { method: 'POST', body: { code: ean, label } }); } catch (err) {
    if (err instanceof ApiError && err.status === 400) { msg.innerHTML = `<span class="error">${esc(err.message)}</span>`; return; }
  }
  handoff = { ean, blob, price_cents: price, reader: server ? server.reader : 'offline' };
  if (navigator.vibrate) navigator.vibrate(60);
  go(`#/preco/${encodeURIComponent(ean)}`);
}
