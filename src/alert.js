// "A nightly job failed": one email per unit per day, with the last 30 log lines.
const { execFileSync } = require('node:child_process');
const { sendMail } = require('./mail');
const { todayLisbon } = require('../public/js/format.mjs');

function journalTail(unit, lines = 30) {
  try {
    return execFileSync('journalctl', ['--user', '-u', unit, '-n', String(lines), '--no-pager', '-o', 'short-iso'], { encoding: 'utf8', timeout: 10000 });
  } catch (err) {
    return `(could not read the journal: ${err.message})`;
  }
}

async function alertFailure(db, unit, { today = todayLisbon(), send = sendMail, tail = journalTail, to = process.env.OPS_EMAIL_TO } = {}) {
  const already = db.prepare('SELECT 1 FROM ops_alerts WHERE unit = ? AND day = ?').get(unit, today);
  if (already) return { sent: false, reason: 'already alerted today' };
  const address = to || db.prepare('SELECT email FROM users WHERE email IS NOT NULL ORDER BY id LIMIT 1').pluck().get();
  if (!address) return { sent: false, reason: 'no address to alert (OPS_EMAIL_TO or user 1 email)' };
  const log = tail(unit);
  const r = await send({
    to: address,
    subject: `Preços: a tarefa ${unit} falhou`,
    text: `A tarefa ${unit} falhou (${new Date().toISOString()}).\n\nÚltimas linhas do registo:\n\n${log}\n\nO estado completo está na app, em Definições → Estado.\nNo máximo um email destes por tarefa e por dia.`,
  });
  if (r.sent) db.prepare('INSERT INTO ops_alerts (unit, day) VALUES (?, ?)').run(unit, today);
  return r;
}

module.exports = { alertFailure, journalTail };
