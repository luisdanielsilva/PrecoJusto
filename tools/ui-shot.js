// usage: node ui-shot.js <path-with-hash> <out.png> [--dark] [--login=x] [--offline-reload] [--click=sel] [--eval=js]
const puppeteer = require(process.env.PUPPETEER_PATH || 'puppeteer');
(async () => {
  const [, , target, out, ...flags] = process.argv;
  const opt = Object.fromEntries(flags.map((f) => { const [k, ...v] = f.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (opt.dark) await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  if (opt.login) await p.setExtraHTTPHeaders({ 'Tailscale-User-Login': opt.login });
  const url = `http://127.0.0.1:${opt.port || 3299}${target}`;
  await p.goto(url, { waitUntil: 'networkidle0' });
  if (opt['offline-reload']) {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await new Promise((r) => setTimeout(r, 500));
    await p.setOfflineMode(true);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (opt.click) { await p.click(opt.click); await new Promise((r) => setTimeout(r, 800)); }
  let evalResult;
  if (opt.eval) evalResult = await p.evaluate(opt.eval);
  await new Promise((r) => setTimeout(r, 400));
  await p.screenshot({ path: out });
  console.log(JSON.stringify({ out, errs: errs.filter((e) => !/Failed to load resource/.test(e) || !opt['offline-reload']), evalResult }));
  await b.close();
})();
