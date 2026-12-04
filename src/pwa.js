// Serves /sw.js with a version that changes whenever a shell file changes, so a deploy reaches the phones.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PUBLIC = path.join(__dirname, '..', 'public');

function shellFiles() {
  const list = ['index.html', 'app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
  for (const f of fs.readdirSync(path.join(PUBLIC, 'js')).filter((n) => n.endsWith('.mjs')).sort()) list.push(`js/${f}`);
  return list;
}

function buildServiceWorker(vendorFiles = {}) {
  const shell = shellFiles();
  const hash = crypto.createHash('sha256');
  for (const f of shell) hash.update(f).update(fs.readFileSync(path.join(PUBLIC, f)));
  for (const [name, file] of Object.entries(vendorFiles)) hash.update(name).update(fs.readFileSync(file));
  const version = hash.digest('hex').slice(0, 12);
  const urls = ['./', ...shell, ...Object.keys(vendorFiles).map((n) => `vendor/${n}`)];
  const body = fs.readFileSync(path.join(__dirname, 'sw-template.js'), 'utf8')
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace('= __SHELL__;', `= ${JSON.stringify(urls)};`);
  return { version, body, urls };
}

module.exports = { buildServiceWorker, shellFiles };
