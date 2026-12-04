#!/usr/bin/env node
// usage: node scripts/top-contributor.js propose [YYYY-MM]   (default: last month; emails the owner the proposal)
//        node scripts/top-contributor.js approve YYYY-MM     (the owner's decision, by hand)
//        node scripts/top-contributor.js reject YYYY-MM
//        node scripts/top-contributor.js ranking [YYYY-MM]
const { openDb, migrate } = require('../src/db');
const tc = require('../src/top-contributor');
const { recordJob } = require('../src/jobs');

const [cmd, arg] = process.argv.slice(2);
const db = openDb();
migrate(db);
const month = arg || tc.lastMonth();
const owner = () => db.prepare('SELECT id, email FROM users WHERE is_admin = 1 ORDER BY id LIMIT 1').get();

(async () => {
  if (cmd === 'propose') {
    await recordJob(db, 'top-contributor', async () => {
      const r = tc.proposeWinner(db, month);
      console.log(JSON.stringify(r, null, 1));
      if (r.ok && !r.already) {
        const to = process.env.OPS_EMAIL_TO || owner()?.email;
        const lines = r.ranking.map((x, i) => `${i + 1}. ${x.alias || `utilizador ${x.user_id}`}: ${x.points} pontos (${x.prices} preços)`).join('\n');
        if (to) await require('../src/mail').sendMail({ to, subject: `Preços: contribuidor do mês ${month} para aprovar`,
          text: `Proposta: ${r.ranking[0].alias || `utilizador ${r.winner.user_id}`}, ${r.winner.points} pontos.\n\n${lines}\n\nPara aprovar: node scripts/top-contributor.js approve ${month}\nPara rejeitar: node scripts/top-contributor.js reject ${month}` });
      }
      return { result: r.ok && !r.already ? 'ok' : 'skipped', note: r.reason || null };
    });
  } else if (cmd === 'approve') {
    const r = tc.approveWinner(db, month, owner()?.id ?? null);
    console.log(JSON.stringify(r, null, 1));
    if (!r.ok) process.exitCode = 1;
  } else if (cmd === 'reject') {
    console.log(tc.rejectProposal(db, month) ? 'proposal removed' : 'nothing to remove (approved proposals stay)');
  } else if (cmd === 'ranking') {
    console.table(tc.ranking(db, month));
  } else {
    console.error('usage: top-contributor.js propose|approve|reject|ranking [YYYY-MM]');
    process.exitCode = 2;
  }
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
