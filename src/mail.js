// Email through the existing Resend SMTP setup (same settings as the portfolio tracker). Credentials only in .env.
const nodemailer = require('nodemailer');

function mailConfig(env = process.env) {
  const missing = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'MAIL_FROM'].filter((k) => !env[k]);
  return {
    ok: missing.length === 0,
    missing,
    transport: { host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), secure: env.SMTP_USE_TLS !== 'false' && Number(env.SMTP_PORT || 465) === 465, auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } },
    from: env.MAIL_FROM,
  };
}

// → { sent: true, id } | { sent: false, reason }. Never throws for "not configured".
async function sendMail({ to, subject, text, html, headers, attachments }, { transport, env = process.env } = {}) {
  const cfg = mailConfig(env);
  if (!transport && !cfg.ok) return { sent: false, reason: `email not configured (missing ${cfg.missing.join(', ')})` };
  const t = transport || nodemailer.createTransport(cfg.transport);
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { sent: false, reason: 'no valid address' };
  const info = await t.sendMail({ from: cfg.from || env.MAIL_FROM || "Preços <noreply@localhost>", to, subject, text, html, headers, attachments });
  return { sent: true, id: info.messageId, raw: info };
}

module.exports = { sendMail, mailConfig };
