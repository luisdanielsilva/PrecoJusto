// On opening the app near a store: what in your basket is cheaper here, and what is cheaper elsewhere (#61).
import { api } from './api.mjs';
import { positionIfAllowed, nearestStore } from './geo.mjs';
import { formatPrice } from './format.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function nearBanner(container, { append = false } = {}) {
  const pos = await positionIfAllowed();
  if (!pos) return;
  let stores;
  try { ({ stores } = await api('stores')); } catch { return; }
  const near = nearestStore(stores, pos, 200);
  if (!near || near.store.chain === 'other') return;
  let r;
  try { r = await api(`basket/here?chain=${encodeURIComponent(near.store.chain)}`); } catch { return; }
  if (!r.cheaper_here.length && !r.cheaper_elsewhere.length) return;
  const others = [...new Set(r.cheaper_elsewhere.map((i) => i.other_chain))];
  const banner = document.createElement('section');
  banner.className = 'card near-banner';
  const row = (i, here) => `<li><span>${esc(i.name)}</span><span>${formatPrice(i.price_cents)}${here ? '' : ` <span class="muted">· ${esc(i.other_chain)} ${formatPrice(i.other_cents)}</span>`}</span></li>`;
  banner.innerHTML = `
    <button type="button" class="banner-head">
      <strong>No ${esc(near.store.name)}</strong>
      <span>${r.cheaper_here.length} do teu cabaz ${r.cheaper_here.length === 1 ? 'está' : 'estão'} mais barato${r.cheaper_here.length === 1 ? '' : 's'} aqui${r.cheaper_elsewhere.length ? ` · ${r.cheaper_elsewhere.length} no ${esc(others.join(' / '))}` : ''}</span>
    </button>
    <div class="banner-body" hidden>
      ${r.cheaper_here.length ? `<h3 class="section">Mais barato aqui</h3><ul class="rows">${r.cheaper_here.map((i) => row(i, true)).join('')}</ul>` : ''}
      ${r.cheaper_elsewhere.length ? `<h3 class="section">Mais barato noutra loja</h3><ul class="rows">${r.cheaper_elsewhere.map((i) => row(i, false)).join('')}</ul>` : ''}
      <p class="muted small">Preços online de hoje ou ontem; confirma na prateleira.</p>
    </div>`;
  banner.querySelector('.banner-head').addEventListener('click', () => { const b = banner.querySelector('.banner-body'); b.hidden = !b.hidden; });
  if (container.isConnected) container[append ? 'append' : 'prepend'](banner); // below the scan screen, so it never pushes the camera down
}
