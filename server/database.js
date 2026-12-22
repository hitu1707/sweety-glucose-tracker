import pg from 'pg';

export function createPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Set DATABASE_URL in .env before starting Sweety.');
  }

  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
}
