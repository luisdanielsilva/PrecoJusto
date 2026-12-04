// A new product starts the matcher batch in the background (detached; the scan never waits).
const path = require('node:path');
const { spawn } = require('node:child_process');

function attachMatcherTrigger(events, { enabled = Boolean(process.env.MATCHER_MCP), spawnImpl = spawn } = {}) {
  if (!enabled) return;
  events.on('product:created', () => {
    const child = spawnImpl(process.execPath, ['--env-file-if-exists=.env', path.join(__dirname, '..', '..', 'scripts', 'matcher-batch.js')], {
      cwd: path.join(__dirname, '..', '..'), detached: true, stdio: 'ignore',
    });
    child.unref();
  });
}

module.exports = { attachMatcherTrigger };
