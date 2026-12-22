import pg from 'pg';

export function createPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Set DATABASE_URL in .env before starting Sweety.');
  }

  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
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
