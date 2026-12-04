// Public aliases: 3–20 characters, letters, digits and . _ -, never email-like, a short blocklist, unique ignoring case.
const BLOCKED = ['admin', 'administrador', 'precos', 'preços', 'precojusto', 'suporte', 'moderador', 'continente', 'pingodoce', 'lidl', 'aldi', 'mercadona',
  'merda', 'caralho', 'puta', 'foda', 'cona', 'porra', 'fuck', 'shit'];
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function checkAlias(alias) {
  if (typeof alias !== 'string') return 'Escolhe uma alcunha.';
  const a = alias.trim();
  if (a.length < 3 || a.length > 20) return 'A alcunha deve ter entre 3 e 20 caracteres.';
  if (/@|\.(pt|com|net|org)$/i.test(a)) return 'A alcunha não pode parecer um email.';
  if (!/^[\p{L}\p{N}._-]+$/u.test(a)) return 'Usa só letras, números, ponto, hífen ou _.';
  const f = fold(a).replace(/[._-]/g, '');
  if (BLOCKED.some((b) => f.includes(fold(b).replace(/[._-]/g, '')))) return 'Essa alcunha não é permitida. Escolhe outra.';
  return null;
}

function setAlias(db, userId, alias) {
  const problem = checkAlias(alias);
  if (problem) return { ok: false, message: problem };
  const a = alias.trim();
  const taken = db.prepare('SELECT id FROM users WHERE lower(alias) = lower(?) AND id != ?').get(a, userId);
  if (taken) return { ok: false, message: 'Essa alcunha já existe. Escolhe outra.' };
  db.prepare('UPDATE users SET alias = ? WHERE id = ?').run(a, userId);
  return { ok: true, alias: a };
}

module.exports = { checkAlias, setAlias };
