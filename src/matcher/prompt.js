const fs = require('node:fs');
const path = require('node:path');

const TEMPLATE = fs.readFileSync(path.join(__dirname, 'prompt.md'), 'utf8');

// Product and chains go into the prompt as data; the text fields are flattened so they can't add instructions or lines.
function buildPrompt(product, chains) {
  const clean = (v) => (v ? String(v).replace(/[\r\n{}]+/g, ' ').replace(/\s+/g, ' ').slice(0, 120).trim() : 'unknown');
  return TEMPLATE
    .replaceAll('{{ean}}', String(product.ean).replace(/\D/g, ''))
    .replaceAll('{{name}}', clean(product.name))
    .replaceAll('{{brand}}', clean(product.brand))
    .replaceAll('{{quantity}}', clean(product.quantity))
    .replaceAll('{{chains}}', chains.map((c) => `- ${clean(c)}`).join('\n'));
}

module.exports = { buildPrompt };
