import { route, start } from './app.mjs';
import { scanView } from './views/scan.mjs';
import { productView } from './views/product.mjs';
import { priceView } from './views/price.mjs';
import { purchasesView } from './views/purchases.mjs';
import { basketView } from './views/basket.mjs';
import { settingsView } from './views/settings.mjs';
import { statusView } from './views/status.mjs';
import { receiptNewView, receiptReviewView } from './views/receipt.mjs';
import { labelView } from './views/label.mjs';
import { renderIndexChart } from './index-chart.mjs';
import { communityView, dealFormView, threadView, moderationView, channelView } from './views/community.mjs';
import { statsView } from './views/stats.mjs';
import { pointsView } from './views/points.mjs';
import { requestView } from './views/request.mjs';
import { equivalentsView } from './views/equivalents.mjs';

route('digitalizar', scanView);
route('p', productView);

route('preco', priceView);

route('compras', purchasesView);
route('cabaz', basketView);
route('definicoes', settingsView);
route('estado', statusView);
route('ler-talao', receiptNewView);
route('etiqueta', labelView);
route('talao', receiptReviewView);
route('comunidade', communityView);
route('promocao', dealFormView);
route('forum', threadView);
route('canal', channelView);
route('moderacao', moderationView);
route('estatisticas', statsView);
route('pontos', pointsView);
route('pedido', requestView);
route('equivalentes', equivalentsView);
route('indice', async (el) => {
  el.innerHTML = '<section class="card"><h2>Índice do cabaz · Braga</h2><div class="index-chart"><p class="muted">A carregar…</p></div></section>';
  const idx = await fetch('api/index').then((r) => r.json()).catch(() => null);
  renderIndexChart(el.querySelector('.index-chart'), idx);
});

start();
