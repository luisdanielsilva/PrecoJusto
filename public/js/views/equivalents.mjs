// "Equivalentes" (admin only): own-brand products of different chains that the AI thinks are the same product.
// Nothing is compared across chains until the owner approves. The same decision can be made on Telegram or from
// Cursor; the latest one counts, and a decision can be changed here.
import { api, ApiError } from '../api.mjs';
import { toast } from '../app.mjs';
import { formatPrice } from '../format.mjs';
import { esc } from './product.mjs';

const CONF = { high: 'alta', medium: 'média', low: 'baixa' };
const STATUS = { proposed: 'Por decidir', approved: '✅ Aprovado', rejected: '❌ Rejeitado' };
const VIA = { telegram: 'no Telegram', link: 'pelo Cursor', app: 'na app' };

const product = (p) => `<a class="what" href="#/p/${encodeURIComponent(p.ean)}"><strong>${esc(p.chain || '?')}</strong> · ${esc(p.name || p.ean)}${p.quantity ? ` <span class="muted">${esc(p.quantity)}</span>` : ''}</a>${p.price_cents != null ? ` <span class="muted">${formatPrice(p.price_cents)}</span>` : ''}`;

function row(e) {
  const buttons = [
    e.status !== 'approved' ? `<button type="button" class="decide" data-id="${e.id}" data-action="approve">Aprovar</button>` : '',
    e.status !== 'rejected' ? `<button type="button" class="secondary decide" data-id="${e.id}" data-action="reject">Rejeitar</button>` : '',
  ].join(' ');
  return `<li class="eq-row" data-id="${e.id}"><div>
    <p class="small"><strong>${STATUS[e.status] || esc(e.status)}</strong>${e.decided_via ? ` <span class="muted">${VIA[e.decided_via] || ''}</span>` : ''} · <span class="muted">confiança ${CONF[e.confidence] || '?'}</span></p>
    <p>${product(e.a)}<br>${product(e.b)}</p>
    <p class="muted small">${esc(e.reasons || '')}</p>
    <p>${buttons}</p></div></li>`;
}

export async function equivalentsView(el) {
  el.innerHTML = '<section class="card"><h2>Equivalentes de marca própria</h2><p class="muted">A carregar…</p></section>';
  const card = el.querySelector('.card');
  const draw = async () => {
    let data;
    try { data = await api('equivalents'); } catch (err) {
      card.innerHTML = `<h2>Equivalentes de marca própria</h2><p class="muted">${err instanceof ApiError && err.status === 403 ? 'Só para administradores.' : 'Sem rede.'}</p>`;
      return;
    }
    card.innerHTML = `<h2>Equivalentes de marca própria</h2>
      <p class="muted small">Produtos de marca própria de cadeias diferentes que a IA acha iguais. Só são comparados depois de aprovados. Também podes decidir no Telegram ou pelo Cursor.</p>
      ${data.pairs.length ? `<ul class="rows">${data.pairs.map(row).join('')}</ul>` : '<p class="muted">Ainda não há pares propostos.</p>'}
      ${data.not_equivalent ? `<p class="muted small">${data.not_equivalent} par(es) que a IA achou diferentes não são mostrados.</p>` : ''}`;
  };
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('.decide');
    if (!b) return;
    b.disabled = true;
    try {
      await api(`equivalents/${b.dataset.id}`, { method: 'POST', body: { action: b.dataset.action } });
      toast(b.dataset.action === 'approve' ? 'Aprovado.' : 'Rejeitado.');
      await draw();
    } catch (err) {
      b.disabled = false;
      toast(err instanceof ApiError ? err.message : 'Sem rede.');
    }
  });
  await draw();
}
