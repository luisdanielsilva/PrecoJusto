import * as queue from '../queue.mjs';
import { api, ApiError } from '../api.mjs';
import { syncNow } from '../sync.mjs';
import { go, toast } from '../app.mjs';
import { formatPrice, formatDay } from '../format.mjs';
import { esc } from './product.mjs';

function storeName(id) {
  try {
    const kept = JSON.parse(localStorage.getItem('pj_stores'));
    const s = kept && kept.stores.find((x) => x.id === id);
    return s ? s.name : id;
  } catch { return id; }
}

// "Por enviar": purchases still on the phone. Items the server refused wait here for Corrigir or Apagar.
export async function outboxCard() {
  const items = await queue.list().catch(() => []);
  if (!items.length) return null;
  const card = document.createElement('section');
  card.className = 'card outbox';
  card.innerHTML = `
    <h2>Por enviar (${items.length})</h2>
    <p class="muted">Ficam guardados neste telemóvel e são enviados quando houver rede.</p>
    <ul class="rows">${items.map((it) => `
      <li data-id="${esc(it.client_id)}" class="${it.error ? 'has-error' : ''}">
        <div><strong>${formatPrice(it.price_cents)}</strong> · ${esc(storeName(it.store_id))} · ${formatDay(it.day)}<br>
          <span class="muted">Código ${esc(it.ean)}</span>
          ${it.error ? `<br><span class="error">Erro: ${esc(it.error)}</span>` : ''}</div>
        ${it.error ? '<div class="actions"><button type="button" class="secondary fix">Corrigir</button><button type="button" class="secondary del">Apagar</button></div>' : ''}
      </li>`).join('')}</ul>
    <button type="button" class="secondary send-now">Enviar agora</button>`;
  card.addEventListener('click', async (e) => {
    const li = e.target.closest('li');
    if (e.target.closest('.send-now')) {
      const r = await syncNow();
      toast(r.stopped ? 'Ainda sem rede.' : `${r.sent} enviado(s).`);
      go('#/compras');
    } else if (li && e.target.closest('.del')) {
      if (!confirm('Apagar este preço do telemóvel?')) return;
      await queue.remove(li.dataset.id);
      go('#/compras');
    } else if (li && e.target.closest('.fix')) {
      const it = await queue.get(li.dataset.id);
      sessionStorage.setItem('pj_fix', JSON.stringify(it));
      await queue.remove(it.client_id);
      go(`#/preco/${encodeURIComponent(it.ean)}`);
    }
  });
  return card;
}

function purchaseRow(p, me) {
  const li = document.createElement('li');
  li.className = 'purchase';
  li.innerHTML = `
    <a class="what" href="#/p/${encodeURIComponent(p.ean)}">
      <strong>${esc(p.product_name || 'Produto sem nome')}</strong>${p.quantity ? ` <span class="muted">${esc(p.quantity)}</span>` : ''}<br>
      <span class="muted">${esc(p.store_name)} · ${formatDay(p.day)} · ${esc(p.user_name)}</span>
    </a>
    <div class="right">
      <strong class="price">${formatPrice(p.price_cents)}</strong>
      ${p.user_id === me ? '<button type="button" class="link del-purchase">Apagar</button>' : ''}
    </div>`;
  const del = li.querySelector('.del-purchase');
  if (del) {
    del.addEventListener('click', async () => {
      if (!confirm(`Apagar ${formatPrice(p.price_cents)} — ${p.product_name || 'produto'}?`)) return;
      try {
        await api(`purchase/${p.id}`, { method: 'DELETE' });
        li.remove();
        toast('Apagado.');
      } catch (err) {
        toast(err instanceof ApiError ? err.message : 'Sem rede: tenta de novo.');
      }
    });
  }
  return li;
}

export async function purchasesView(el) {
  el.replaceChildren();
  const card = await outboxCard();
  if (card) el.append(card);
  const read = document.createElement('a');
  read.href = '#/ler-talao';
  read.className = 'btn secondary read-receipt';
  read.textContent = '🧾 Ler talão';
  el.append(read);
  const list = document.createElement('section');
  list.className = 'card';
  list.innerHTML = '<h2>Compras</h2><p class="muted">A carregar…</p>';
  el.append(list);
  try {
    const { purchases, me } = await api('recent');
    if (!purchases.length) {
      list.innerHTML = '<h2>Compras</h2><p class="muted">Ainda não há compras. Digitaliza um produto e guarda o preço.</p>';
      return;
    }
    const ul = document.createElement('ul');
    ul.className = 'rows purchases';
    ul.append(...purchases.map((p) => purchaseRow(p, me)));
    list.replaceChildren(Object.assign(document.createElement('h2'), { textContent: 'Compras' }), ul);
  } catch {
    list.innerHTML = '<h2>Compras</h2><p class="muted">Sem rede: a lista aparece quando houver ligação.</p>';
  }
}
