// "Promoções a Decorrer" (owner, 2026-12-06): promotion announcements in a fixed forum channel, then shown to every
// user, one at a time, on the Comunidade tab. Each one stays on air for an hour, or until the next one arrives, but
// never under a minute: announcements that come faster queue up and get a minute each.
const ON_AIR_MS = 60 * 60 * 1000;
const MIN_ON_AIR_MS = 60 * 1000;
const PROMO_CHANNEL = 'promocoes';

const euros = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;

// The announcement as forum text (the thread's first post), so the channel reads like any other conversation.
function promoBody(p, storeName) {
  return [
    p.promo,
    `Loja: ${storeName}`,
    p.normal_cents ? `Preço normal: ${euros(p.normal_cents)}` : null,
    p.promo_cents ? `Preço em promoção: ${euros(p.promo_cents)}` : null,
    p.discount_pct ? `Desconto: ${p.discount_pct} %` : null,
  ].filter(Boolean).join('\n');
}

// Check what was sent: {product, store_id, promo?, normal_cents?, promo_cents?, discount_pct?}. → {ok, promo} | {ok:false, message}
function checkPromo(db, b = {}) {
  const fail = (message) => ({ ok: false, message });
  const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
  const cents = (v) => (v == null || v === '' ? null : Number.isInteger(v) && v > 0 && v <= 50000 ? v : NaN);
  const product = text(b.product, 80);
  if (!product || product.length < 2) return fail('Escreve o produto.');
  const store = db.prepare('SELECT id, name FROM stores WHERE id = ?').get(b.store_id);
  if (!store) return fail('Escolhe a loja.');
  const normal = cents(b.normal_cents);
  const promoPrice = cents(b.promo_cents);
  if (Number.isNaN(normal) || Number.isNaN(promoPrice)) return fail('Preço inválido.');
  let pct = b.discount_pct == null || b.discount_pct === '' ? null : b.discount_pct;
  if (pct !== null && !(Number.isInteger(pct) && pct >= 1 && pct <= 95)) return fail('O desconto deve ser entre 1 e 95 %.');
  if (!promoPrice && !pct) return fail('Indica o preço em promoção ou o desconto.');
  if (normal && promoPrice && promoPrice >= normal) return fail('O preço em promoção tem de ser mais baixo do que o normal.');
  if (normal && promoPrice && !pct) pct = Math.round((1 - promoPrice / normal) * 100) || null;
  return { ok: true, store, promo: { product, store_id: store.id, promo: text(b.promo, 80), normal_cents: normal, promo_cents: promoPrice, discount_pct: pct } };
}

// Its time on air: right away, or a minute after the one before if that one is still on its first minute.
// The one before then ends when this one starts.
function schedule(db, now) {
  const last = db.prepare(`SELECT pp.thread_id, pp.on_air_at, pp.off_air_at FROM promo_posts pp JOIN threads t ON t.id = pp.thread_id
    WHERE t.hidden = 0 ORDER BY pp.on_air_at DESC LIMIT 1`).get();
  const on = last ? Math.max(now, last.on_air_at + MIN_ON_AIR_MS) : now;
  if (last && last.off_air_at > on) db.prepare('UPDATE promo_posts SET off_air_at = ? WHERE thread_id = ?').run(on, last.thread_id);
  return { on_air_at: on, off_air_at: on + ON_AIR_MS };
}

function postPromo(db, userId, body, { now = Date.now(), addPost }) {
  const c = checkPromo(db, body);
  if (!c.ok) return c;
  const p = c.promo;
  const id = db.transaction(() => {
    const { lastInsertRowid: threadId } = db.prepare("INSERT INTO threads (kind, title, user_id, channel) VALUES ('forum', ?, ?, ?)").run(p.product, userId, PROMO_CHANNEL);
    addPost(db, threadId, userId, promoBody(p, c.store.name));
    const air = schedule(db, now);
    db.prepare(`INSERT INTO promo_posts (thread_id, product, store_id, promo, normal_cents, promo_cents, discount_pct, on_air_at, off_air_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(threadId, p.product, p.store_id, p.promo, p.normal_cents, p.promo_cents, p.discount_pct, air.on_air_at, air.off_air_at);
    return threadId;
  })();
  return { ok: true, id };
}

const PROMO_FIELDS = `pp.thread_id AS id, pp.product, pp.promo, pp.normal_cents, pp.promo_cents, pp.discount_pct, pp.on_air_at, pp.off_air_at,
  s.name AS store, s.chain, COALESCE(u.alias, u.name) AS by`;
const PROMO_JOINS = `FROM promo_posts pp JOIN threads t ON t.id = pp.thread_id JOIN stores s ON s.id = pp.store_id LEFT JOIN users u ON u.id = t.user_id`;

// What everyone sees now, and when to look again (the next change: this one ends or the next queued one starts).
function promoOnAir(db, now = Date.now()) {
  const current = db.prepare(`SELECT ${PROMO_FIELDS} ${PROMO_JOINS}
    WHERE t.hidden = 0 AND pp.on_air_at <= ? AND pp.off_air_at > ? ORDER BY pp.on_air_at DESC LIMIT 1`).get(now, now) || null;
  const next = db.prepare(`SELECT MIN(pp.on_air_at) FROM promo_posts pp JOIN threads t ON t.id = pp.thread_id WHERE t.hidden = 0 AND pp.on_air_at > ?`).pluck().get(now);
  const changes = [current && current.off_air_at, next].filter(Boolean);
  return { current, queued: db.prepare(`SELECT COUNT(*) FROM promo_posts pp JOIN threads t ON t.id = pp.thread_id WHERE t.hidden = 0 AND pp.on_air_at > ?`).pluck().get(now),
    next_change_at: changes.length ? Math.min(...changes) : null };
}

function promoOf(db, threadId) {
  return db.prepare(`SELECT ${PROMO_FIELDS} ${PROMO_JOINS} WHERE pp.thread_id = ?`).get(threadId) || null;
}

module.exports = { postPromo, promoOnAir, promoOf, checkPromo, schedule, ON_AIR_MS, MIN_ON_AIR_MS, PROMO_CHANNEL };
