import * as queue from '../queue.mjs';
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

export async function purchasesView(el) {
  el.replaceChildren();
  const card = await outboxCard();
  if (card) el.append(card);
  const list = document.createElement('section');
  list.className = 'card';
  list.innerHTML = '<h2>Compras</h2><p class="muted">As compras guardadas aparecem aqui (passo 021).</p>';
  el.append(list);
}
