// Supermarkets from OpenStreetMap (Overpass API). Data © OpenStreetMap contributors, ODbL.

// Brand/name prefix → chain. Order matters: the first match wins.
const CHAINS = [
  ['Continente', /^continente(?![\p{L}\p{N}])/iu],
  ['Pingo Doce', /^pingo doce(?![\p{L}\p{N}])/iu],
  ['Lidl', /^lidl(?![\p{L}\p{N}])/iu],
  ['Aldi', /^aldi(?![\p{L}\p{N}])/iu],
  ['Mercadona', /^mercadona(?![\p{L}\p{N}])/iu],
  ['Intermarché', /^intermarch[ée](?![\p{L}\p{N}])/iu],
  ['Auchan', /^(my )?auchan(?![\p{L}\p{N}])/iu],
  ['Minipreço', /^minipre[çc]o(?![\p{L}\p{N}])/iu],
  ['E.Leclerc', /^e\.?\s?leclerc(?![\p{L}\p{N}])/iu],
  ['Froiz', /^froiz(?![\p{L}\p{N}])/iu],
  // Cash & carry: open to anyone with a card, and people do their shopping there.
  ['Recheio', /^recheio(?![\p{L}\p{N}])/iu],
  ['Makro', /^makro(?![\p{L}\p{N}])/iu],
];
const WHOLESALE = new Set(['Recheio', 'Makro']);

// Shops tagged as supermarket/convenience that don't sell groceries in the usual sense.
const NOT_GROCERY = /^(bp|shell|galp|repsol|cepsa|prio|darty|worten)(?![\p{L}\p{N}])/iu;

const BRAGA_BBOX = [41.46, -8.53, 41.62, -8.29]; // south, west, north, east

const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

// Overpass reports query and server errors as an HTML page with status 200; keep the message, not the page header.
function overpassError(text) {
  const m = text.match(/Error<\/strong>:\s*([^<]+)/);
  return (m ? m[1] : text.slice(0, 80)).replace(/\s+/g, ' ').trim();
}

function overpassQuery([s, w, n, e] = BRAGA_BBOX) {
  const box = `${s},${w},${n},${e}`;
  return `[out:json][timeout:25];(nwr["shop"="supermarket"](${box});nwr["shop"="convenience"]["brand"](${box});nwr["shop"="wholesale"]["brand"~"^(Recheio|Makro)$",i](${box}););out center tags;`;
}

function chainFor(tags = {}) {
  for (const text of [tags.brand, tags.name]) {
    if (!text) continue;
    for (const part of String(text).split(';')) {
      if (NOT_GROCERY.test(part.trim())) return null;
      const hit = CHAINS.find(([, re]) => re.test(part.trim()));
      if (hit) return hit[0];
    }
  }
  return 'other';
}

// Overpass JSON → rows for the stores table. Skips non-grocery shops and unbranded convenience shops.
function parseOverpass(json) {
  const rows = [];
  for (const el of json.elements || []) {
    const tags = el.tags || {};
    const chain = chainFor(tags);
    if (!chain) continue;
    if (tags.shop === 'convenience' && chain === 'other') continue;
    if (tags.shop === 'wholesale' && !WHOLESALE.has(chain)) continue; // only the food cash & carries
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) continue;
    const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
    rows.push({
      id: `${el.type}/${el.id}`,
      chain,
      name: tags.name || tags.brand || 'Supermercado (sem nome)',
      city: tags['addr:city'] || null,
      lat,
      lon,
      address: street || null,
    });
  }
  return rows;
}

// After a full refresh: stores in the answer are open again; the others count one more miss, and close at 3.
function markMissing(db, seenIds, { closeAfter = 3 } = {}) {
  const seen = new Set(seenIds);
  let closed = 0;
  db.transaction(() => {
    for (const { id, missing_count: n, closed: wasClosed } of db.prepare('SELECT id, missing_count, closed FROM stores').all()) {
      if (seen.has(id)) {
        if (n || wasClosed) db.prepare('UPDATE stores SET missing_count = 0, closed = 0 WHERE id = ?').run(id);
        continue;
      }
      const missing = n + 1;
      const close = missing >= closeAfter ? 1 : 0;
      if (close && !wasClosed) closed += 1;
      db.prepare('UPDATE stores SET missing_count = ?, closed = ? WHERE id = ?').run(missing, close, id);
    }
  })();
  return { closed };
}

// Inserts new stores and updates known ones. Stores missing from this answer are kept.
function upsertStores(db, rows) {
  const stmt = db.prepare(`
    INSERT INTO stores (id, chain, name, city, lat, lon, address, updated_at)
    VALUES (@id, @chain, @name, @city, @lat, @lon, @address, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    ON CONFLICT (id) DO UPDATE SET chain = excluded.chain, name = excluded.name, city = excluded.city,
      lat = excluded.lat, lon = excluded.lon, address = excluded.address, updated_at = excluded.updated_at`);
  const before = db.prepare('SELECT COUNT(*) FROM stores').pluck().get();
  db.transaction(() => { for (const r of rows) stmt.run(r); })();
  const after = db.prepare('SELECT COUNT(*) FROM stores').pluck().get();
  return { received: rows.length, added: after - before };
}

async function fetchOverpass({ query = overpassQuery(), servers = OVERPASS_SERVERS, fetchImpl = fetch, userAgent } = {}) {
  const errors = [];
  for (const url of servers) {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': userAgent || 'PrecoJusto (github.com/luisdanielsilva/PrecoJusto)' },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(60000),
      });
      const text = await res.text();
      if (!res.ok || !text.trimStart().startsWith('{')) throw new Error(`HTTP ${res.status}: ${overpassError(text)}`);
      return JSON.parse(text);
    } catch (err) {
      errors.push(`${url}: ${err.message}`);
    }
  }
  throw new Error(`all Overpass servers failed:\n  ${errors.join('\n  ')}`);
}

module.exports = { chainFor, parseOverpass, upsertStores, markMissing, fetchOverpass, overpassQuery, BRAGA_BBOX, CHAINS };
