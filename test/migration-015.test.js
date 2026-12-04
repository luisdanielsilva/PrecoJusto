const { test } = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('aliases are unique ignoring case; existing users and purchases are untouched', async (t) => {
  const { db } = await startApp(t, { users: [{ name: 'Ana' }, { name: 'Rui' }] });
  db.prepare("UPDATE users SET alias = 'Poupadora' WHERE id = 1").run();
  assert.throws(() => db.prepare("UPDATE users SET alias = 'POUPADORA' WHERE id = 2").run(), /UNIQUE/);
  db.prepare("UPDATE users SET alias = 'Rui_Braga' WHERE id = 2").run();
  assert.deepStrictEqual(db.prepare('SELECT name, alias, last_contribution FROM users ORDER BY id').all(),
    [{ name: 'Ana', alias: 'Poupadora', last_contribution: null }, { name: 'Rui', alias: 'Rui_Braga', last_contribution: null }]);
});
