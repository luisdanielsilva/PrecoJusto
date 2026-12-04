#!/usr/bin/env node
// One polite request to a product page: status, whether a bot wall answered, and the price found.
// usage: node scripts/probe-price.js <url> [<url>...]   → one JSON line per URL (appended to logs/probes.log)
const fs = require('node:fs');
const path = require('node:path');
const { extractPrice, isBlocked } = require('../src/tracker/extract');
const { appendLog } = require('../src/logfile');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const chainOf = (url) => (/pingodoce\.pt/.test(url) ? 'Pingo Doce' : /continente\.pt/.test(url) ? 'Continente' : 'other');

(async () => {
  const urls = process.argv.slice(2);
  if (!urls.length) { console.error('usage: node scripts/probe-price.js <url>...'); process.exit(2); }
  const logDir = path.join(__dirname, '..', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  for (const [i, url] of urls.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 4000 + Math.random() * 8000));
    const line = { at: new Date().toISOString(), chain: chainOf(url), url };
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'pt-PT,pt;q=0.9', accept: 'text/html' }, signal: AbortSignal.timeout(25000) });
      const html = await res.text();
      line.status = res.status;
      line.blocked = isBlocked(res.status, html);
      if (!line.blocked) line.price = extractPrice(html, line.chain);
    } catch (err) {
      line.error = err.message;
    }
    console.log(JSON.stringify(line));
    appendLog(path.join(logDir, 'probes.log'), JSON.stringify(line));
  }
})();
