import { readFile } from 'node:fs/promises';
import { ConfigError } from './config.js';
import { logFailure } from './http-errors.js';
import { createPool } from './repositories/database.js';

let pool;
try {
  pool = createPool();
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  console.info('Sweety database is ready.');
} catch (error) {
  if (error instanceof ConfigError) console.error(error.message);
  else {
    console.error('Could not apply the database schema. Check the database settings and permissions.');
    logFailure('migration_failed', error);
  }
  process.exitCode = 1;
} finally {
  await pool?.end();
}
