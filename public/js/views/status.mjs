import { api } from '../api.mjs';
import { esc } from './product.mjs';

const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-PT', { timeZone: 'Europe/Lisbon', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : 'nunca');
const JOB_NAMES = { tracker: 'Preços online (diário)', matcher: 'Procura de produtos', 'weekly-email': 'Email semanal', 'drop-email': 'Email de baixas', stores: 'Lojas (semanal)', equivalents: 'Equivalentes de marca própria (diário)' };

export async function statusView(el) {
  el.innerHTML = '<section class="card"><h2>Estado</h2><p class="muted">A carregar…</p></section>';
  let h;
  try { h = await api('health/details'); } catch { el.innerHTML = '<section class="card"><h2>Estado</h2><p class="muted">Sem rede.</p></section>'; return; }
  const c = h.counts;
  el.innerHTML = `
    <section class="card status">
      <h2>Estado</h2>
      ${h.problems.length ? `<ul class="problems">${h.problems.map((p) => `<li>⚠️ ${esc(p)}</li>`).join('')}</ul>` : '<p class="ok">✓ Está tudo a correr.</p>'}
      <div class="stats">
        <div class="stat"><span class="muted">Produtos</span><strong>${c.products}</strong></div>
        <div class="stat"><span class="muted">Compras</span><strong>${c.purchases}</strong></div>
        <div class="stat"><span class="muted">Associados</span><strong>${c.matched_links}</strong></div>
      </div>
      <h3 class="section">Tarefas</h3>
      <ul class="rows">${h.jobs.map((j) => `<li><span>${esc(JOB_NAMES[j.job] || j.job)}<br><span class="muted small">${when(j.started_at)}${j.note ? ` · ${esc(j.note)}` : ''}</span></span>
        <span class="${j.result === 'failed' ? 'error' : 'muted'}">${j.result === 'ok' ? '✓ ok' : j.result === 'failed' ? '✗ falhou' : j.result === 'skipped' ? 'nada a fazer' : '—'}</span></li>`).join('')}</ul>
      <h3 class="section">Cópia de segurança</h3>
      <p class="${h.backup ? '' : 'error'}">${h.backup ? `${esc(h.backup.file)} · ${(h.backup.bytes / 1024).toFixed(0)} KB · ${when(h.backup.at)} · ${h.backup.count} guardadas` : 'Nenhuma ainda.'}</p>
      ${h.stuck.length ? `<h3 class="section error">À espera do matcher há mais de 1 dia</h3><ul class="rows">${h.stuck.map((s) => `<li class="error"><span>${esc(s.name || s.ean)} · ${esc(s.chain)}</span><span>${when(s.updated_at)}</span></li>`).join('')}</ul>` : ''}
      ${h.failing.length ? `<h3 class="section">Links com falhas</h3><ul class="rows">${h.failing.map((f) => `<li><span>${esc(f.name || f.ean)} · ${esc(f.chain)}<br><span class="muted small">${esc(f.last_error || '')}</span></span><span>${f.fail_count}×</span></li>`).join('')}</ul>` : ''}
      <h3 class="section">Últimos emails</h3>
      ${h.emails.length ? `<ul class="rows">${h.emails.map((e) => `<li><span>${esc(e.kind)} · ${esc(e.name)}</span><span class="muted">${when(e.sent_at)}</span></li>`).join('')}</ul>` : '<p class="muted">Nenhum ainda.</p>'}
    </section>`;
}
