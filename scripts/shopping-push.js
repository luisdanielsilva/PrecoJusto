#!/usr/bin/env node
// Every 15 minutes: a push 30 minutes before each person's usual shopping time (#94).
const { openDb, migrate } = require('../src/db');
const { sendShoppingPushes } = require('../src/shopping-time');

const db = openDb();
migrate(db);
sendShoppingPushes(db).then((r) => { if (r.sent) console.log(JSON.stringify(r)); })
  .catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.close());
