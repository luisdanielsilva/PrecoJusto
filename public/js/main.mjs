import { route, start } from './app.mjs';

route('digitalizar', (el) => {
  el.innerHTML = '<section class="card"><h2>Digitalizar</h2><p class="muted">O leitor de códigos de barras chega no passo 014.</p></section>';
});

route('compras', (el) => {
  el.innerHTML = '<section class="card"><h2>Compras</h2><p class="muted">As compras guardadas aparecem aqui (passo 021).</p></section>';
});

start();
