import { api, ApiError } from '../api.mjs';
import { toast } from '../app.mjs';
import { esc } from './product.mjs';

export async function settingsView(el) {
  el.innerHTML = '<section class="card settings"><h2>Definições</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.settings');
  let s;
  try { s = await api('settings'); } catch { card.innerHTML = '<h2>Definições</h2><p class="muted">Sem rede.</p>'; return; }
  card.innerHTML = `
    <h2>Definições</h2>
    <h3 class="section">Emails</h3>
    <p class="muted small">${s.email ? `Enviados para ${esc(s.email)}.` : 'Ainda não tens email registado: os emails não são enviados.'}</p>
    <ul class="rows toggles">${s.channels.map((c) => `
      <li><label for="t-${esc(c.channel)}">${esc(c.label)}</label>
        <input type="checkbox" role="switch" id="t-${esc(c.channel)}" data-channel="${esc(c.channel)}" ${c.enabled ? 'checked' : ''}></li>`).join('')}</ul>
    <p class="muted small">Cada email tem também um link para deixar de o receber.</p>
    <h3 class="section">Sistema</h3>
    <p><a href="#/estado">Estado: as tarefas correram?</a></p>`;
  card.addEventListener('change', async (e) => {
    const box = e.target.closest('input[data-channel]');
    if (!box) return;
    try {
      await api(`settings/${box.dataset.channel}`, { method: 'POST', body: { enabled: box.checked } });
      toast(box.checked ? 'Ligado.' : 'Desligado.');
    } catch (err) {
      box.checked = !box.checked;
      toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.');
    }
  });
}
