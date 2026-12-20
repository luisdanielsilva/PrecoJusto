import { api, ApiError } from '../api.mjs';
import { state, toast } from '../app.mjs';
import { esc } from './product.mjs';

const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

// Web push (#93). On iPhone it works only in the app added to the home screen (iOS 16.4+).
async function setupPush(card) {
  const box = card.querySelector('#t-push');
  const msg = card.querySelector('.push-msg');
  const testBtn = card.querySelector('.push-test');
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) {
    box.disabled = true;
    msg.textContent = 'Neste iPhone, as notificações só funcionam com o Preços adicionado ao ecrã principal (Partilhar → Adicionar ao ecrã principal).';
    return;
  }
  const { key, enabled } = await api('push/key').catch(() => ({}));
  if (!key) { box.disabled = true; msg.textContent = 'As notificações ainda não estão ligadas no servidor.'; return; }
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  box.checked = Boolean(enabled && existing);
  testBtn.hidden = !box.checked;
  box.addEventListener('change', async (e) => {
    e.stopPropagation();
    try {
      if (box.checked) {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Sem autorização para notificações.');
        const sub = existing || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
        await api('push/subscribe', { method: 'POST', body: sub.toJSON() });
        msg.textContent = 'Notificações ligadas neste telemóvel.';
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) await sub.unsubscribe();
        await api('push/unsubscribe', { method: 'POST', body: { endpoint: sub && sub.endpoint } });
        msg.textContent = 'Notificações desligadas.';
      }
      testBtn.hidden = !box.checked;
    } catch (err) {
      box.checked = !box.checked;
      msg.textContent = err.message || 'Não foi possível.';
    }
  }, true);
  testBtn.addEventListener('click', async () => {
    const r = await api('push/test', { method: 'POST' }).catch((err) => ({ reason: err.message }));
    msg.textContent = r.sent ? 'Enviada: deve aparecer dentro de segundos.' : `Não enviada: ${r.reason || 'sem subscrição'}`;
  });
}

export async function settingsView(el) {
  el.innerHTML = '<section class="card settings"><h2>Definições</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.settings');
  let s;
  try { s = await api('settings'); } catch { card.innerHTML = '<h2>Definições</h2><p class="muted">Sem rede.</p>'; return; }
  const imp = await api('profile').catch(() => null);
  if (imp) {
    const box = document.createElement('section');
    box.className = 'card impact';
    box.innerHTML = `<h2>O teu impacto</h2>
      <p class="headline">Os teus preços foram vistos <strong>${imp.views_this_month.toLocaleString('pt-PT')}</strong> ${imp.views_this_month === 1 ? 'vez' : 'vezes'} este mês.</p>
      <div class="stats"><div class="stat"><span class="muted">Pontos</span><strong>${imp.points_total}</strong><span class="muted">${imp.points_this_month} este mês</span></div>
      <div class="stat"><span class="muted">Preços verificados</span><strong>${imp.verified_prices}</strong></div>
      <div class="stat"><span class="muted">Lojas</span><strong>${imp.stores}</strong></div></div>`;
    el.prepend(box);
  }
  card.innerHTML = `
    <h2>Definições</h2>
    <h3 class="section">Emails</h3>
    <p class="muted small">${s.email ? `Enviados para ${esc(s.email)}.` : 'Ainda não tens email registado: os emails não são enviados.'}</p>
    <ul class="rows toggles">${s.channels.map((c) => `
      <li><label for="t-${esc(c.channel)}">${esc(c.label)}</label>
        <input type="checkbox" role="switch" id="t-${esc(c.channel)}" data-channel="${esc(c.channel)}" ${c.enabled ? 'checked' : ''}></li>`).join('')}</ul>
    <p class="muted small">Cada email tem também um link para deixar de o receber.</p>
    <h3 class="section">Notificações no telemóvel</h3>
    <ul class="rows toggles"><li><label for="t-push">Avisos do Preços (baixas de preço, antes de ires às compras)</label>
      <input type="checkbox" role="switch" id="t-push"></li></ul>
    <p class="push-msg muted small"></p>
    <button type="button" class="secondary push-test" hidden>Enviar notificação de teste</button>
    <h3 class="section">Sistema</h3>
    <p><a href="#/estado">Estado: as tarefas correram?</a> · <a href="#/moderacao">Moderação</a> · <a href="#/equivalentes">Equivalentes</a></p>
    <h3 class="section">Conta</h3>
    <form class="delete-account">
      <p class="muted small">Apagar a conta remove o teu email, a alcunha, as definições e o teu histórico. Os preços que já partilhaste ficam, sem ligação a ti. Não dá para desfazer.</p>
      <input name="confirm" autocomplete="off" placeholder="Escreve APAGAR">
      <button type="submit" class="danger">Apagar a minha conta</button>
    </form>
    <h3 class="section">Sobre</h3>
    <p class="muted small about">Preços <span class="app-version">${state.version ? `v${esc(state.version)}` : ''}</span> · <a href="privacidade.html">Privacidade</a> · <a href="termos.html">Termos</a><br>
      Dados: Open Food Facts · Open Prices · © contribuidores do OpenStreetMap</p>`;
  if (!state.version) fetch('health').then((r) => r.json()).then((h) => { state.version = h.version; const v = card.querySelector('.app-version'); if (v) v.textContent = `v${h.version}`; }).catch(() => {});
  card.querySelector('.delete-account').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('me/delete', { method: 'POST', body: { confirm: f.confirm.value.trim() } });
      try { localStorage.clear(); } catch { /* ignore */ }
      location.href = './';
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.');
    }
  });
  setupPush(card);
  card.addEventListener('change', async (e) => {
    const box = e.target.closest('input[data-channel]');
    if (e.target.id === 't-push') return;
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
