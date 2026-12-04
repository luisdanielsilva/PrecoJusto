const { test } = require('node:test');
const assert = require('node:assert');
const nodemailer = require('nodemailer');
const { sendMail, mailConfig } = require('../src/mail');

test('not configured: says what is missing, sends nothing, never throws', async () => {
  const r = await sendMail({ to: 'a@example.com', subject: 's', text: 't' }, { env: {} });
  assert.strictEqual(r.sent, false);
  assert.match(r.reason, /SMTP_HOST.*MAIL_FROM/);
  assert.strictEqual(mailConfig({ SMTP_HOST: 'h', SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASSWORD: 'p', MAIL_FROM: 'f' }).ok, true);
});

test('a configured send carries from, to, subject, plain text and HTML', async () => {
  const transport = nodemailer.createTransport({ jsonTransport: true });
  const env = { MAIL_FROM: 'Preços <precos@example.com>' };
  const r = await sendMail({ to: 'ana@example.com', subject: 'Olá', text: 'texto', html: '<p>html</p>' }, { transport, env });
  assert.strictEqual(r.sent, true);
  const msg = JSON.parse(r.raw.message);
  assert.strictEqual(msg.from.address, 'precos@example.com');
  assert.strictEqual(msg.to[0].address, 'ana@example.com');
  assert.strictEqual(msg.text, 'texto');
  assert.strictEqual(msg.html, '<p>html</p>');
});

test('no valid address: not sent', async () => {
  const transport = nodemailer.createTransport({ jsonTransport: true });
  assert.strictEqual((await sendMail({ to: null, subject: 's', text: 't' }, { transport })).sent, false);
  assert.strictEqual((await sendMail({ to: 'nope', subject: 's', text: 't' }, { transport })).sent, false);
});
