import { api, ApiError } from '../api.mjs';
import { fitToScreen } from '../fit.mjs';
import { normalise } from '../barcode.mjs';
import { startScanner, cameraErrorMessage } from '../scanner.mjs';
import { go } from '../app.mjs';
import { nearBanner } from '../near-banner.mjs';
import { openAsk } from './request.mjs';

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
      <div class="scan-fit">
        <div class="viewfinder"><video playsinline muted></video><div class="aim"><i class="laser" hidden></i></div></div>
        <p class="scan-msg muted" role="status">A abrir a câmara…</p>
        <p class="scan-code" aria-live="polite" hidden></p>
        <button type="button" class="secondary type-code">Escrever código</button>
        <div class="scan-row">
          <a class="btn secondary read-label" href="#/etiqueta">🏷️ Fotografar etiqueta</a>
          <a class="btn secondary read-receipt" href="#/ler-talao">🧾 Ler talão</a>
        </div>
      </div>
      <p class="muted small receipt-hint">A etiqueta da prateleira tem o código e o preço: uma foto chega. O talão junta de uma vez os produtos e os preços que pagaste.</p>
      <form class="manual" hidden>
        <label for="manual-code">Código de barras</label>
        <input id="manual-code" inputmode="numeric" autocomplete="off" pattern="[0-9 ]*" maxlength="16" placeholder="ex.: 5601234567892">
        <button type="submit">Abrir produto</button>
      </form>
    </section>`;
  // Camera, message and the three buttons fill exactly the screen between the header and the tab bar: no scrolling.
  fitToScreen(el.querySelector('.scan-fit'));
  nearBanner(el, { append: true }).catch(() => {});
  // An open ask (#234): one slim line above the camera (the camera gives up the room, so it all still fits).
  openAsk().then((r) => {
    const left = r ? r.items.filter((i) => !i.done).length : 0;
    if (!left || !el.isConnected) return;
    const a = document.createElement('a');
    a.className = 'ask-pill';
    a.href = '#/pedido';
    a.innerHTML = `📋 Pedido: ${left} ${left === 1 ? 'produto' : 'produtos'} por atualizar aqui · <strong>+${r.points_each} pontos cada</strong>`;
    el.querySelector('.scan-fit').prepend(a);
  });
  const msg = el.querySelector('.scan-msg');
  const codeLine = el.querySelector('.scan-code');
  const laser = el.querySelector('.laser');
  const showError = (text) => { msg.textContent = text; msg.classList.add('error'); };
  const showInfo = (text) => { msg.textContent = text; msg.classList.remove('error'); };
  // The number just read, on its own line under the message.
  const showCode = (code) => { codeLine.textContent = code; codeLine.hidden = !code; };

  let stop = null;
  let busy = false;
  let alive = true;
  startScanner(el.querySelector('video'), async (code) => {
    if (busy) return;
    busy = true;
    laser.classList.add('hit');
    showInfo('Código lido');
    showCode(code);
    await openCode(code, showError);
    laser.classList.remove('hit');
    busy = false;
  }).then((s) => {
    if (!alive) { s(); return; }
    stop = s;
    laser.hidden = false; // the red line runs while the camera is looking for a code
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

  const onHide = () => { if (document.hidden && stop) { stop(); stop = null; laser.hidden = true; showCode(''); showInfo('Câmara parada.'); } };
  document.addEventListener('visibilitychange', onHide);
  // Leaving the screen always turns the camera off.
  return () => { alive = false; document.removeEventListener('visibilitychange', onHide); if (stop) stop(); };
}
