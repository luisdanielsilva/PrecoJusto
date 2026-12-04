// Reads settings from the environment (.env is loaded by `node --env-file-if-exists`).
// Fails at start-up with a clear message instead of misbehaving later.

function loadConfig(env = process.env, required = []) {
  for (const name of required) {
    if (!env[name] || !String(env[name]).trim()) {
      throw new Error(`Missing required setting ${name} (see .env.example)`);
    }
  }

  const port = env.PORT === undefined ? 3210 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number between 1 and 65535, got "${env.PORT}"`);
  }

  // Always localhost: in Part 1 the only way in is Tailscale (see docs, issue #4).
  return {
    port,
    host: '127.0.0.1',
    cookieSecret: env.COOKIE_SECRET,
    secureCookies: env.NODE_ENV === 'production',
  };
}

module.exports = { loadConfig };
