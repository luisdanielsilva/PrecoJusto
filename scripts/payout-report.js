#!/usr/bin/env node
// usage: node scripts/payout-report.js [YYYY-MM]            the report (default: last month); also prints CSV
//        node scripts/payout-report.js YYYY-MM --record    writes that month's due payouts (unpaid)
//        node scripts/payout-report.js --paid <id> --method <cash|gift_card|...> [--reference text]
// Paying out waits for the owner's decision on the method (#124).
const { parseArgs } = require('node:util');
const { openDb, migrate } = require('../src/db');
const { payoutReport, recordPayouts, markPaid } = require('../src/payouts');
const { lastMonth } = require('../src/top-contributor');

const { values, positionals } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, paid: { type: 'string' }, method: { type: 'string' }, reference: { type: 'string' } } });
const db = openDb();
migrate(db);
const eur = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
if (values.paid) {
  console.log(JSON.stringify(markPaid(db, Number(values.paid), { method: values.method, reference: values.reference })));
} else {
  const month = positionals[0] || lastMonth();
  const r = payoutReport(db, month);
  console.log(`Payouts for ${month} (minimum ${eur(r.minimum_cents)})\n`);
  console.log('| person | earned to date | paid before | due now | carried over |\n|---|---|---|---|---|');
  for (const x of r.rows) console.log(`| ${x.alias || `user ${x.user_id}`} | ${eur(x.earned_cents)} | ${eur(x.paid_before_cents)} | ${eur(x.due_cents)} | ${eur(x.carried_cents)} |`);
  const t = r.totals;
  console.log(`| **total** | ${eur(t.earned_cents)} | ${eur(t.paid_before_cents)} | ${eur(t.due_cents)} | ${eur(t.carried_cents)} |`);
  console.log(`\nledger: ${eur(r.ledger_cents)} — ${r.balanced ? 'MATCHES to the cent' : 'DOES NOT MATCH: do not pay'}`);
  if (r.unverified_cents) console.log(`cents on prices no longer verified (never paid): ${eur(r.unverified_cents)}`);
  if (r.prizes.length) console.log(`\nTop-contributor gift cards: ${r.prizes.map((p) => `${p.month} ${p.alias || `user ${p.user_id}`} ${eur(p.prize_cents)}${p.paid_at ? ' (paid)' : ''}`).join('; ')}`);
  console.log('\nCSV\nuser_id,alias,earned_cents,paid_before_cents,due_cents,carried_cents');
  for (const x of r.rows) console.log([x.user_id, x.alias || '', x.earned_cents, x.paid_before_cents, x.due_cents, x.carried_cents].join(','));
  if (values.record) console.log('\n' + JSON.stringify(recordPayouts(db, month)));
  if (!r.balanced) process.exitCode = 1;
}
db.close();
