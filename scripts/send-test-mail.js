#!/usr/bin/env node
// usage: node scripts/send-test-mail.js <user id>   — sends a short test email (plain text + HTML).
const { openDb, migrate } = require('../src/db');
const { sendMail } = require('../src/mail');

(async () => {
  const db = openDb();
  migrate(db);
  const u = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(Number(process.argv[2]));
  db.close();
  if (!u) { console.error('unknown user'); process.exit(2); }
  const r = await sendMail({
    to: u.email,
    subject: 'Preços: email de teste',
    text: `Olá ${u.name},\n\nSe estás a ler isto, o Preços já consegue enviar-te emails.\n\n— Preços`,
    html: `<p>Olá ${u.name},</p><p>Se estás a ler isto, o Preços já consegue enviar-te emails.</p><p>— Preços</p>`,
  });
  console.log(r.sent ? `sent to user ${u.id} (${r.id})` : `NOT sent: ${r.reason}`);
  process.exit(r.sent ? 0 : 1);
})();
