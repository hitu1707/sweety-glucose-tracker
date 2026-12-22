import { createApp } from './app.js';
import { checkDatabase, createPool } from './repositories/database.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const secureCookies = process.env.COOKIE_SECURE === undefined
  ? process.env.NODE_ENV === 'production'
  : process.env.COOKIE_SECURE === 'true';
const db = createPool();

db.on('error', (error) => console.error('Database connection lost.', error.code ?? error.name));
try {
  await checkDatabase(db);
} catch (error) {
  console.error('Could not open the Sweety database. Check DATABASE_URL and run npm run db:migrate.');
  await db.end();
  process.exitCode = 1;
}

if (!process.exitCode) {
  const server = createApp({ db, secureCookies }).listen(port, host, () => {
    console.log(`Sweety is listening at http://${host}:${port}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => db.end()));
  }
}
