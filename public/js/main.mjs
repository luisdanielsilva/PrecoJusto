import { route, start } from './app.mjs';
import { scanView } from './views/scan.mjs';
import { productView } from './views/product.mjs';

route('digitalizar', scanView);
route('p', productView);

route('preco', (el) => {
  el.innerHTML = '<section class="card"><h2>Guardar preço</h2><p class="muted">O formulário do preço chega no passo 017.</p></section>';
});

route('compras', (el) => {
  el.innerHTML = '<section class="card"><h2>Compras</h2><p class="muted">As compras guardadas aparecem aqui (passo 021).</p></section>';
});

start();
