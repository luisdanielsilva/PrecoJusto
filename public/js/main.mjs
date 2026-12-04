import { route, start } from './app.mjs';
import { scanView } from './views/scan.mjs';
import { productView } from './views/product.mjs';
import { priceView } from './views/price.mjs';

route('digitalizar', scanView);
route('p', productView);

route('preco', priceView);

route('compras', (el) => {
  el.innerHTML = '<section class="card"><h2>Compras</h2><p class="muted">As compras guardadas aparecem aqui (passo 021).</p></section>';
});

start();
