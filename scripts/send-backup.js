#!/usr/bin/env node
// Emails one encrypted backup file to BACKUP_EMAIL_TO. Called by backup-offsite.sh.
const fs = require('node:fs');
const path = require('node:path');
const { sendMail } = require('../src/mail');

const file = process.argv[2];
if (!file || !fs.existsSync(file) || !file.endsWith('.gpg')) { console.error('send-backup: give an encrypted .gpg file'); process.exit(1); }
const name = path.basename(file);
const kb = Math.round(fs.statSync(file).size / 1024);
sendMail({
  to: process.env.BACKUP_EMAIL_TO,
  subject: `Preços: cópia de segurança ${name.replace(/^precos-|\.db\.gz\.gpg$/g, '')}`,
  text: `Cópia de segurança semanal da base de dados do Preços (${kb} KB), cifrada com a frase-passe de backup (BACKUP_PASSPHRASE).\n\n`
    + `Para recuperar:\n  gpg -d ${name} | gunzip > precos.db\n\nAs fotos de etiquetas não vão incluídas (são temporárias).`,
  attachments: [{ filename: name, path: file, contentType: 'application/octet-stream' }],
}).then((r) => {
  if (!r.sent) { console.error(`send-backup: ${r.reason}`); process.exit(1); }
  console.log(`emailed ${name} (${kb} KB) to ${process.env.BACKUP_EMAIL_TO}`);
}).catch((err) => { console.error(`send-backup: ${err.message}`); process.exit(1); });
