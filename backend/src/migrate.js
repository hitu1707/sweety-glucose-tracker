import { readFile } from 'node:fs/promises';
import { createPool } from './repositories/database.js';

let pool;
try {
  pool = createPool();
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  console.log('Sweety database is ready.');
} catch {
  console.error('Could not apply the database schema. Check the database settings and permissions.');
  process.exitCode = 1;
} finally {
  await pool?.end();
}
