import pg from 'pg';
import { readDatabaseConfig } from '../config.js';

export function createPool({ limitStatements = false, max } = {}) {
  const config = { ...readDatabaseConfig(), max };
  if (limitStatements) config.onConnect = (client) => client.query("SET statement_timeout = '10s'");
  const pool = new pg.Pool(config);
  pool.on('error', () => console.error('Database connection lost.'));
  return pool;
}

export async function checkDatabase(db) {
  await db.query('SELECT id FROM users LIMIT 0');
}

export async function withTransaction(db, operation) {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
