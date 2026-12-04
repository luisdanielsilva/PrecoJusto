#!/usr/bin/env node
// Monday 09:00: the bot's weekly discussion thread (#113). Logged in job_runs.
const Anthropic = require('@anthropic-ai/sdk');
const { openDb, migrate } = require('../src/db');
const { postWeeklyThread } = require('../src/bot');
const { recordJob } = require('../src/jobs');

const db = openDb();
migrate(db);
recordJob(db, 'bot', async () => {
  const r = await postWeeklyThread(db, { client: new Anthropic() });
  return { result: r.posted ? 'ok' : 'skipped', note: r.posted ? r.title : r.reason };
}).then((r) => console.log(JSON.stringify(r))).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
