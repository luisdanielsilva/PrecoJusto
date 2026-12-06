// Takes a label photo with the in-app camera (never the gallery). The canvas re-encode also drops the phone's metadata.
import { errorMessage } from './errors.mjs';
export async function capturePhoto(container, { ready = (kb) => `Foto da etiqueta pronta (${kb} KB). É enviada com o preço.` } = {}) {
  container.innerHTML = `<div class="viewfinder"><video playsinline muted></video></div>
    <div class="row-buttons"><button type="button" class="shoot">Tirar foto</button><button type="button" class="secondary cancel">Cancelar</button></div>`;
  const video = container.querySelector('video');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } }, audio: false });
  video.srcObject = stream;
  await video.play();
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  return new Promise((resolve) => {
    container.querySelector('.cancel').addEventListener('click', () => { stop(); container.innerHTML = ''; resolve(null); });
    container.querySelector('.shoot').addEventListener('click', () => {
      const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(video.videoWidth * scale);
      c.height = Math.round(video.videoHeight * scale);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      stop();
      c.toBlob((blob) => {
        container.innerHTML = `<p class="muted small">${ready(Math.round(blob.size / 1024))}</p>`;
        resolve(blob);
      }, 'image/jpeg', 0.85);
    });
  });
}

// A photo of a new product's package, for everyone to recognise it (and, later, for Open Food Facts).
export async function uploadProductPhoto(ean, blob) {
  const res = await fetch(`api/product/${encodeURIComponent(ean)}/photo`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin' });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(b.message || errorMessage(b.error, res.status));
  return b.product;
}

export async function uploadPhoto(purchaseId, blob, pos = null) {
  // The position is only used (and kept) for invited pro scanners' inside-the-store check (#120).
  const q = pos ? `?lat=${pos.lat}&lon=${pos.lon}&at=${encodeURIComponent(pos.at)}` : '';
  const res = await fetch(`api/purchase/${purchaseId}/photo${q}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin' });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.message || errorMessage(b.error, res.status)); }
  return res.json();
}
