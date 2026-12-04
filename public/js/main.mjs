import { route, start } from './app.mjs';
import { scanView } from './views/scan.mjs';
import { productView } from './views/product.mjs';
import { priceView } from './views/price.mjs';
import { purchasesView } from './views/purchases.mjs';
import { basketView } from './views/basket.mjs';
import { settingsView } from './views/settings.mjs';
import { statusView } from './views/status.mjs';
import { receiptNewView, receiptReviewView } from './views/receipt.mjs';

route('digitalizar', scanView);
route('p', productView);

route('preco', priceView);

route('compras', purchasesView);
route('cabaz', basketView);
route('definicoes', settingsView);
route('estado', statusView);
route('ler-talao', receiptNewView);
route('talao', receiptReviewView);

start();
