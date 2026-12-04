// Fetches one product page politely. Chains that refuse automated access are never requested.
const { extractPrice, isBlocked } = require('./extract');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

// Continente answers every automated request with a Cloudflare challenge (#24): we respect that and don't ask.
const NO_AUTOMATED_ACCESS = new Set(['Continente']);

const CHAIN_BY_HOST = [[/(^|\.)pingodoce\.pt$/, 'Pingo Doce'], [/(^|\.)continente\.pt$/, 'Continente']];

function chainForUrl(url) {
  let host;
  try { host = new URL(url).hostname; } catch { return null; }
  const hit = CHAIN_BY_HOST.find(([re]) => re.test(host));
  return hit ? hit[1] : null;
}

// → { status, blocked, price, error, chain, skipped }
async function fetchPrice(url, { fetchImpl = fetch, timeoutMs = 25000, today } = {}) {
  const chain = chainForUrl(url);
  if (!chain) return { chain, error: 'not a known chain page' };
  if (NO_AUTOMATED_ACCESS.has(chain)) return { chain, skipped: true, error: `${chain} blocks automated access (#24); not requested` };
  let res;
  let html;
  try {
    res = await fetchImpl(url, { headers: { 'user-agent': UA, 'accept-language': 'pt-PT,pt;q=0.9', accept: 'text/html' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
    html = await res.text();
  } catch (err) {
    return { chain, error: err.name === 'TimeoutError' ? 'timeout' : err.message };
  }
  if (isBlocked(res.status, html)) return { chain, status: res.status, blocked: true, error: `blocked (HTTP ${res.status})` };
  if (!res.ok) return { chain, status: res.status, error: `HTTP ${res.status}` };
  const price = extractPrice(html, chain, { today });
  return price ? { chain, status: res.status, price } : { chain, status: res.status, error: 'no price found on the page' };
}

module.exports = { fetchPrice, chainForUrl, NO_AUTOMATED_ACCESS };
