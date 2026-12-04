// Prices typed the Portuguese way → integer cents. Shared by the phone and the server.
export const MAX_CENTS = 50000; // 500 €: anything above is a typo for a grocery item

// "1,05" "1.05" "1,05 €" "€1,05" "1" "0,5" → {ok: true, cents}; otherwise {ok: false, message}
export function parsePrice(input) {
  const text = String(input ?? '').replace(/[\s ]/g, '').replace(/€|EUR/gi, '');
  if (!text) return { ok: false, message: 'Escreve o preço.' };
  if (text.startsWith('-')) return { ok: false, message: 'O preço não pode ser negativo.' };
  const m = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!m) {
    if (/^\d+[.,]\d{3,}$/.test(text)) return { ok: false, message: 'Usa no máximo 2 casas decimais (ex.: 1,05).' };
    return { ok: false, message: 'Preço inválido. Escreve por exemplo 1,05.' };
  }
  const cents = Number(m[1]) * 100 + Number((m[2] || '0').padEnd(2, '0'));
  if (cents <= 0) return { ok: false, message: 'O preço tem de ser maior que zero.' };
  if (cents > MAX_CENTS) return { ok: false, message: 'Preço acima de 500 €: confirma se está certo.' };
  return { ok: true, cents };
}
