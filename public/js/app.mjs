// Preços app shell: hash routes, bottom bar, "who are you", online/offline state.
import { api, ApiError } from './api.mjs';
import * as queue from './queue.mjs';
import { startAutoSync } from './sync.mjs';
import { refreshHere } from './here.mjs';
import { getStores } from './store-picker.mjs';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');

export const state = { user: null, online: navigator.onLine };

const routes = new Map();
export function route(name, render) { routes.set(name, render); }

function currentRoute() {
  const [name, ...args] = (location.hash.replace(/^#\/?/, '') || 'digitalizar').split('/');
  return { name, args: args.map(decodeURIComponent) };
}

let cleanup = null;
async function render() {
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  const { name, args } = currentRoute();
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.dataset.route === name);
  const fn = routes.get(name) || routes.get('digitalizar');
  view.replaceChildren();
  cleanup = (await fn(view, ...args)) || null;
}

export function toast(text, ms = 2500) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

export function go(hash) {
  if (location.hash === hash) render(); else location.hash = hash;
}

function setOnline(on) {
  state.online = on;
  $('#offline').hidden = on;
}

// The last known user is kept on the phone, so the app still knows who you are without signal.
function rememberUser(user) {
  state.user = user;
  $('#who').textContent = user ? user.name : '';
  try { if (user) localStorage.setItem('pj_user', JSON.stringify(user)); else localStorage.removeItem('pj_user'); } catch { /* private mode */ }
}

function lastKnownUser() {
  try { return JSON.parse(localStorage.getItem('pj_user')); } catch { return null; }
}

async function chooseAlias() {
  const dlg = $('#choose-alias');
  const form = dlg.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { alias } = await api('me/alias', { method: 'POST', body: { alias: form.alias.value } });
      rememberUser({ ...state.user, name: alias, alias, needs_alias: false });
      dlg.close();
    } catch (err) {
      form.querySelector('.alias-msg').textContent = err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.';
    }
  };
  dlg.showModal();
}

async function whoAmI() {
  try {
    rememberUser(await api('me'));
    if (state.user.needs_alias) chooseAlias();
    return true;
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) { rememberUser(lastKnownUser()); return true; } // offline: keep going
    // Public site (Part 2): a visitor who isn't logged in gets the landing page, not the household name picker.
    const h = await fetch('health').then((r) => r.json()).catch(() => ({}));
    if (h.public) { location.replace('inicio.html'); return false; }
    rememberUser(null);
    await chooseUser();
    return false;
  }
}

async function chooseUser() {
  const users = await api('users');
  const dlg = $('#choose-user');
  const list = $('#choose-user .names');
  list.replaceChildren(...users.map((u) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = u.name;
    b.addEventListener('click', async () => {
      rememberUser(await api('me', { method: 'POST', body: { user_id: u.id } }));
      dlg.close();
      render();
    });
    return b;
  }));
  if (!users.length) list.textContent = '';
  const form = dlg.querySelector('.email-login');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.login-msg');
    try {
      const r = await api('auth/request', { method: 'POST', body: { email: form.email.value } });
      msg.textContent = r.message;
    } catch (err) {
      msg.textContent = err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.';
    }
  };
  dlg.showModal();
}

// "3 por enviar" next to the user's name while purchases wait on the phone.
async function showWaiting() {
  let n = 0;
  try { n = await queue.count(); } catch { /* storage unavailable */ }
  const el = $('#waiting');
  el.hidden = n === 0;
  el.textContent = `${n} por enviar`;
}

// "⭐ 12" in the header (all your points), and "+N pontos" when prices of yours were confirmed since you last looked. Points are only
// earned on confirmation, which happens later (another person, a label photo or a receipt), so it's news worth showing.
export async function refreshPoints() {
  if (!state.user) return;
  let total;
  let confirmed;
  try { ({ total, confirmed_total: confirmed } = await api('points')); } catch { return; }
  const badge = $('#points');
  badge.hidden = false;
  badge.textContent = `⭐ ${total}`;
  let seen = null;
  try { seen = localStorage.getItem('pj_points_seen'); } catch { /* private mode */ }
  // Only confirmations are news: your own +1 for saving was already shown when you saved.
  if (seen !== null && confirmed > Number(seen)) {
    const n = confirmed - Number(seen);
    toast(`Ganhaste +${n} ${n === 1 ? 'ponto' : 'pontos'} com preços confirmados. Obrigado!`, 4000);
  }
  try { localStorage.setItem('pj_points_seen', String(confirmed)); } catch { /* private mode */ }
}

export async function start() {
  queue.onChange(showWaiting);
  showWaiting();
  addEventListener('online', () => setOnline(true));
  addEventListener('offline', () => setOnline(false));
  setOnline(navigator.onLine);
  addEventListener('hashchange', render);
  fetch('health').then((r) => r.json()).then((h) => { $('#version').textContent = `v${h.version}`; }).catch(() => setOnline(false));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Which store you're in: a fresh position on opening the app and on coming back to it, so the store from home or
  // from the last shop is never assumed (here.mjs). Never asks for the location by itself.
  const locate = (gap) => refreshHere(getStores, { minGapMs: gap }).catch(() => {});
  if (await whoAmI()) { render(); refreshPoints(); locate(0); }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refreshPoints();
    if (state.user) locate(2 * 60 * 1000);
  });
  // Send what was saved without signal: now, when the phone is back online, and every minute while anything waits.
  startAutoSync({
    onDone: (r) => { if (!r.stopped) setOnline(true); if (r.sent) { toast(`${r.sent} preço(s) enviado(s).`); refreshPoints(); } },
    onTick: () => { if (navigator.onLine !== state.online) setOnline(navigator.onLine); },
  });
}
