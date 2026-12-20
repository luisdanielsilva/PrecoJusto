// One glance: did everything run? Counts, last run of each job, failing links, stuck matcher work, last backup, last emails.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const JOBS = ['tracker', 'matcher', 'weekly-email', 'drop-email', 'stores', 'equivalents'];

function healthDetails(db, { now = new Date(), backupDir = process.env.BACKUP_DIR || path.join(os.homedir(), 'backups', 'precojusto') } = {}) {
  const count = (sql, ...a) => db.prepare(sql).pluck().get(...a);
  const dayAgo = new Date(now.getTime() - 86400000).toISOString().replace(/\.\d+Z$/, 'Z');
  const jobs = JOBS.map((job) => {
    const r = db.prepare('SELECT job, started_at, ended_at, result, counts, note FROM job_runs WHERE job = ? ORDER BY started_at DESC LIMIT 1').get(job);
    return r ? { ...r, counts: r.counts ? JSON.parse(r.counts) : null } : { job, started_at: null, result: null };
  });
  const stuck = db.prepare(`SELECT l.ean, l.chain, p.name, l.updated_at, l.last_error FROM chain_links l JOIN products p ON p.ean = l.ean
    WHERE l.status = 'pending' AND l.updated_at < ? ORDER BY l.updated_at`).all(dayAgo);
  const failing = db.prepare(`SELECT l.ean, l.chain, p.name, l.fail_count, l.last_error FROM chain_links l JOIN products p ON p.ean = l.ean
    WHERE l.fail_count > 0 ORDER BY l.fail_count DESC LIMIT 20`).all();
  let backup = null;
  try {
    const files = fs.readdirSync(backupDir).filter((f) => /^precos-\d{4}-\d{2}-\d{2}\.db\.gz$/.test(f)).sort();
    if (files.length) {
      const f = files.at(-1);
      const st = fs.statSync(path.join(backupDir, f));
      backup = { file: f, bytes: st.size, at: st.mtime.toISOString(), count: files.length };
    }
  } catch { /* no backup folder yet */ }
  const emails = db.prepare(`SELECT e.kind, e.key, e.sent_at, u.name FROM email_log e JOIN users u ON u.id = e.user_id ORDER BY e.sent_at DESC LIMIT 5`).all();
  const backupOld = !backup || now - new Date(backup.at) > 36 * 3600 * 1000;
  return {
    counts: {
      products: count('SELECT COUNT(*) FROM products'),
      purchases: count('SELECT COUNT(*) FROM purchases WHERE deleted_at IS NULL'),
      matched_links: count("SELECT COUNT(*) FROM chain_links WHERE status = 'matched'"),
      online_prices_today: count("SELECT COUNT(*) FROM online_prices WHERE day = date('now')"),
    },
    jobs, stuck, failing, backup, emails,
    problems: [
      ...(stuck.length ? [`${stuck.length} produto(s) à espera do matcher há mais de 1 dia`] : []),
      ...(backupOld ? ['sem cópia de segurança nas últimas 36 horas'] : []),
      ...jobs.filter((j) => j.result === 'failed').map((j) => `a última execução de ${j.job} falhou`),
    ],
  };
}

module.exports = { healthDetails };
