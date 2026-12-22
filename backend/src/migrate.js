import { readFile } from 'node:fs/promises';
import { createPool } from './repositories/database.js';

const pool = createPool();
try {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  console.log('Sweety database is ready.');
} finally {
  await pool.end();
}
