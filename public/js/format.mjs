// pt-PT formatting helpers, shared by the app (browser) and the tests (Node).

const euro = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' });

// 105 → "1,05 €"
export function formatPrice(cents) {
  if (!Number.isInteger(cents)) return '';
  return euro.format(cents / 100).replace(/ /g, ' ');
}

// "2026-12-03" → "03/12/26"
export function formatDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : '';
}

// Today in Lisbon as "YYYY-MM-DD".
export function todayLisbon(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
