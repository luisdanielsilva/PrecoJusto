// Barcode validation, shared by the server (src/barcode.js) and the phone. Only real retail barcodes pass, always as EAN-13 or EAN-8.

const MESSAGES = {
  bad_length: 'Este código não é um código de barras de produto (EAN-13, EAN-8 ou UPC-A).',
  bad_check_digit: 'O código não está certo (dígito de controlo errado). Tenta ler de novo.',
  in_store_code: 'Código interno da loja (peso variável): não é possível comparar.',
};

// GS1 check digit for the digits before it (works for EAN-8, UPC-A and EAN-13).
function checkDigit(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const fromRight = body.length - i; // 1 for the digit next to the check digit
    sum += Number(body[i]) * (fromRight % 2 === 1 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

const fail = (reason) => ({ ok: false, reason, message: MESSAGES[reason] });

function normalise(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  let ean;
  let format;
  if (digits.length === 13) { ean = digits; format = 'EAN-13'; }
  else if (digits.length === 12) { ean = `0${digits}`; format = 'UPC-A'; }
  else if (digits.length === 8) { ean = digits; format = 'EAN-8'; }
  else return fail('bad_length');

  if (checkDigit(ean.slice(0, -1)) !== Number(ean.at(-1))) return fail('bad_check_digit');

  // Restricted-circulation codes: different in every shop, so they can't be compared.
  const inStore = ean.length === 13 ? ean[0] === '2' || ean.startsWith('02') : ean[0] === '0' || ean[0] === '2';
  if (inStore) return fail('in_store_code');

  return { ok: true, ean, format };
}

export { normalise, checkDigit, MESSAGES };
