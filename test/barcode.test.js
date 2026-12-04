const { test } = require('node:test');
const assert = require('node:assert');
const { normalise, checkDigit } = require('../src/barcode');

test('valid EAN-13 and EAN-8 are kept as they are', () => {
  assert.deepStrictEqual(normalise('5000112637922'), { ok: true, ean: '5000112637922', format: 'EAN-13' });
  assert.deepStrictEqual(normalise('96385074'), { ok: true, ean: '96385074', format: 'EAN-8' });
  assert.deepStrictEqual(normalise('5601234567892'), { ok: true, ean: '5601234567892', format: 'EAN-13' });
});

test('UPC-A becomes the same EAN-13 as its EAN form', () => {
  const upc = normalise('036000291452');
  assert.deepStrictEqual(upc, { ok: true, ean: '0036000291452', format: 'UPC-A' });
  assert.strictEqual(normalise('0036000291452').ean, upc.ean);
});

test('spaces and other non-digits are stripped', () => {
  assert.strictEqual(normalise(' 5000 1126 37922 ').ean, '5000112637922');
  assert.strictEqual(normalise('5000-112637-922').ean, '5000112637922');
});

test('a wrong check digit is rejected with a pt-PT reason', () => {
  const r = normalise('5601234567890');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bad_check_digit');
  assert.match(r.message, /dígito de controlo/);
});

test('in-store codes (weighed fruit, deli counter) are rejected', () => {
  for (const code of ['2123456789014', '0212345678909', '02345673', '20123451']) {
    const fixed = code.slice(0, -1) + checkDigit(code.slice(0, -1));
    const r = normalise(fixed);
    assert.strictEqual(r.ok, false, fixed);
    assert.strictEqual(r.reason, 'in_store_code', fixed);
    assert.match(r.message, /Código interno da loja/);
  }
});

test('wrong lengths are rejected', () => {
  for (const code of ['', '1234567', '12345678901', '12345678901234']) {
    const r = normalise(code);
    assert.strictEqual(r.ok, false, code);
    assert.strictEqual(r.reason, 'bad_length', code);
  }
  assert.strictEqual(normalise(null).reason, 'bad_length');
});

test('check digit helper', () => {
  assert.strictEqual(checkDigit('500011263792'), 2);
  assert.strictEqual(checkDigit('9638507'), 4);
  assert.strictEqual(checkDigit('03600029145'), 2);
});
