import { once } from 'node:events';
import { createApp } from './app.js';
import { ConfigError, readServerConfig } from './config.js';
import { logFailure } from './http-errors.js';
import { checkDatabase, createPool } from './repositories/database.js';

let db;

try {
  db = createPool({ limitStatements: true });
  const { host, port, appOrigin, trustedProxies } = readServerConfig();
  await checkDatabase(db);
  const server = createApp({ db, appOrigin, trustedProxies }).listen(port, host);
  await once(server, 'listening');
  console.info(`Sweety is listening on ${host}:${port}.`);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => db.end()));
  }
} catch (error) {
  if (error instanceof ConfigError) console.error(error.message);
  else {
    console.error('Could not start Sweety. Check the bind address, database connectivity, and schema.');
    logFailure('startup_failed', error);
  }
  await db?.end();
  process.exitCode = 1;
}
