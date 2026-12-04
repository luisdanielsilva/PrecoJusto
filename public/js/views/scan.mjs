import { api, ApiError } from '../api.mjs';
import { normalise } from '../barcode.mjs';
import { startScanner, cameraErrorMessage } from '../scanner.mjs';
import { go } from '../app.mjs';
import { nearBanner } from '../near-banner.mjs';

// Validates on the phone, registers the product, opens its screen. Works offline (product screen shows the barcode only).
export async function openCode(code, showError) {
  const v = normalise(code);
  if (!v.ok) { showError(v.message); return false; }
  try {
    await api('scan', { method: 'POST', body: { code: v.ean } });
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) { showError(err.message); return false; }
    // Offline or server unreachable: carry on with the barcode only.
  }
  if (navigator.vibrate) navigator.vibrate(60);
  go(`#/p/${v.ean}`);
  return true;
}

export function scanView(el) {
  el.innerHTML = `
    <section class="scan">
      <div class="viewfinder"><video playsinline muted></video><div class="aim"></div></div>
      <p class="scan-msg muted" role="status">A abrir a câmara…</p>
      <button type="button" class="secondary type-code">Escrever código</button>
      <form class="manual" hidden>
        <label for="manual-code">Código de barras</label>
        <input id="manual-code" inputmode="numeric" autocomplete="off" pattern="[0-9 ]*" maxlength="16" placeholder="ex.: 5601234567892">
        <button type="submit">Abrir produto</button>
      </form>
    </section>`;
  nearBanner(el).catch(() => {});
  const msg = el.querySelector('.scan-msg');
  const showError = (text) => { msg.textContent = text; msg.classList.add('error'); };
  const showInfo = (text) => { msg.textContent = text; msg.classList.remove('error'); };

  let stop = null;
  let busy = false;
  let alive = true;
  startScanner(el.querySelector('video'), async (code) => {
    if (busy) return;
    busy = true;
    showInfo(`Lido: ${code}`);
    await openCode(code, showError);
    busy = false;
  }).then((s) => {
    if (!alive) { s(); return; }
    stop = s;
    showInfo('Aponta para o código de barras.');
  }).catch((err) => {
    showError(cameraErrorMessage(err));
    el.querySelector('.manual').hidden = false;
  });

  el.querySelector('.type-code').addEventListener('click', () => {
    const form = el.querySelector('.manual');
    form.hidden = false;
    form.querySelector('input').focus();
  });
  el.querySelector('.manual').addEventListener('submit', (e) => {
    e.preventDefault();
    openCode(el.querySelector('#manual-code').value, showError);
  });

  const onHide = () => { if (document.hidden && stop) { stop(); stop = null; showInfo('Câmara parada.'); } };
  document.addEventListener('visibilitychange', onHide);
  // Leaving the screen always turns the camera off.
  return () => { alive = false; document.removeEventListener('visibilitychange', onHide); if (stop) stop(); };
}
