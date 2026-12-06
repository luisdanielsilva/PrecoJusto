// Store picker: one tap when the default is right; otherwise search, recent stores first.
import { api } from './api.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const label = (s) => `${s.name}${s.address ? ` — ${s.address}` : ''}`;

// Matches every word typed against name, chain, address and city (accents ignored).
export function filterStores(stores, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return stores;
  return stores.filter((s) => {
    const hay = fold(`${s.name} ${s.chain} ${s.address || ''} ${s.city || ''}`);
    return words.every((w) => hay.includes(w));
  });
}

// The last store used on this phone, so the 3-hour default also works without signal.
const LAST_KEY = 'pj_last_store';
export function rememberStore(id) { try { localStorage.setItem(LAST_KEY, JSON.stringify({ id, at: Date.now() })); } catch { /* ignore */ } }
function recentLocalStore() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY));
    return v && Date.now() - v.at < 3 * 3600 * 1000 ? v.id : null;
  } catch { return null; }
}

let cache = null;
const CACHE_KEY = 'pj_stores';
async function loadStores() {
  try {
    cache = await api('stores');
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ stores: cache.stores, at: Date.now() })); } catch { /* full */ }
  } catch (err) {
    // Offline: use the copy kept on the phone (no recent/default without the server).
    const kept = (() => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; } })();
    if (!kept) throw err;
    const last = recentLocalStore();
    cache = { stores: kept.stores, recent: last ? [last] : [], default_store_id: last };
  }
  return cache;
}

// The store list for other parts of the app (the current-store check on opening): the copy loaded this session, or
// a fresh load.
export async function getStores() { return (cache || await loadStores()).stores; }

// Renders into `container`; returns { value(), set(id), clear() }. `noDefault`: the phone knows better than the
// server's "last store in 3 hours" (you've moved, or you're somewhere with no known store).
export async function storePicker(container, { preselect, noDefault = false } = {}) {
  const data = await loadStores();
  const byId = new Map(data.stores.map((s) => [s.id, s]));
  let selected = (preselect && byId.has(preselect) && preselect) || (noDefault ? '' : data.default_store_id) || '';

  container.innerHTML = `
    <label>Loja</label>
    <button type="button" class="store-button secondary"></button>
    <dialog class="store-sheet">
      <div class="sheet-head"><strong>Escolhe a loja</strong><button type="button" class="link close">Fechar</button></div>
      <input type="search" class="store-search" placeholder="Procurar (ex.: lidl, rua da feira)" autocomplete="off">
      <div class="store-list" role="listbox"></div>
    </dialog>`;
  const button = container.querySelector('.store-button');
  const sheet = container.querySelector('.store-sheet');
  const search = container.querySelector('.store-search');
  const list = container.querySelector('.store-list');

  const drawButton = () => {
    const s = byId.get(selected);
    const showChain = s && s.chain !== 'other' && !fold(s.name).startsWith(fold(s.chain));
    button.innerHTML = s ? `${showChain ? `<span class="chain">${esc(s.chain)}</span> ` : ''}${esc(label(s))}` : 'Escolhe a loja…';
    button.classList.toggle('empty', !s);
  };
  const row = (s) => `<button type="button" class="store-row${s.id === selected ? ' on' : ''}" data-id="${esc(s.id)}">${esc(label(s))}</button>`;
  const drawList = () => {
    const q = search.value;
    const found = filterStores(data.stores, q);
    let html = '';
    const recent = q ? [] : data.recent.map((id) => byId.get(id)).filter(Boolean);
    if (recent.length) html += `<h3>Recentes</h3>${recent.map(row).join('')}`;
    const groups = new Map();
    for (const s of found) { if (!groups.has(s.chain)) groups.set(s.chain, []); groups.get(s.chain).push(s); }
    for (const [chain, stores] of groups) html += `<h3>${esc(chain === 'other' ? 'Outras' : chain)}</h3>${stores.map(row).join('')}`;
    list.innerHTML = html || '<p class="muted">Nenhuma loja encontrada.</p>';
  };

  button.addEventListener('click', () => { search.value = ''; drawList(); sheet.showModal(); });
  container.querySelector('.close').addEventListener('click', () => sheet.close());
  search.addEventListener('input', drawList);
  list.addEventListener('click', (e) => {
    const b = e.target.closest('.store-row');
    if (!b) return;
    selected = b.dataset.id;
    drawButton();
    sheet.close();
    container.dispatchEvent(new CustomEvent('change', { bubbles: true }));
  });
  drawButton();
  return { value: () => selected, set: (id) => { if (byId.has(id)) { selected = id; drawButton(); } }, clear: () => { selected = ''; drawButton(); }, stores: data.stores };
}
