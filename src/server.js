const { loadConfig } = require('./config');
const { createApp } = require('./app');

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(`Preços: ${err.message}`);
  process.exit(1);
}

const server = createApp().listen(config.port, config.host, () => {
  console.log(`Preços listening on http://${config.host}:${config.port}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
