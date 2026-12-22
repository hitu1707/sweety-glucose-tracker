import bcrypt from 'bcryptjs';
import { calendarDate } from '../../shared/readings.js';
import { ConfigError } from './config.js';
import { logFailure } from './http-errors.js';
import { createPool, withTransaction } from './repositories/database.js';
import { isValidEmail, isValidNewPassword, normalizeEmail } from './services/credentials.js';

class SeedError extends Error {}

let db;
try {
  const demoEmail = normalizeEmail(process.env.DEMO_EMAIL);
  const demoPassword = process.env.DEMO_PASSWORD;

  if (!isValidEmail(demoEmail) || !isValidNewPassword(demoPassword)) {
    throw new SeedError('Set DEMO_EMAIL to a valid email and DEMO_PASSWORD to at least 8 characters and at most 72 bytes.');
  }

  db = createPool();
  const passwordHash = await bcrypt.hash(demoPassword, 10);
  const added = await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO users (name, email, password_hash) VALUES ('Sweety Demo', $1, $2)
       ON CONFLICT (email) DO NOTHING`,
      [demoEmail, passwordHash],
    );

    const { rows: [account] } = await client.query(
      'SELECT id, password_hash FROM users WHERE email = $1 FOR UPDATE',
      [demoEmail],
    );
    if (!await bcrypt.compare(demoPassword, account.password_hash)) {
      throw new SeedError('The demo email belongs to an existing account with a different password. Choose an unused demo email.');
    }

    const { rowCount } = await client.query(
      `WITH dates AS (
         SELECT $2::date AS today, date_trunc('month', $2::date::timestamp)::date AS month_start
       )
       INSERT INTO readings (user_id, reading_date, slot, value)
       SELECT $1, sample.reading_date, sample.slot, sample.value
       FROM dates CROSS JOIN LATERAL (VALUES
         (today, 1, 96), (today, 2, 128), (today, 3, 142), (today, 4, 116),
         (today - 1, 1, 103), (today - 1, 3, 137),
         (month_start - 1, 2, 124), (month_start - 1, 4, 115),
         ((month_start - interval '1 month')::date, 1, 92),
         ((month_start - interval '1 month')::date, 3, 148)
       ) AS sample(reading_date, slot, value)
       ON CONFLICT (user_id, reading_date, slot) DO NOTHING`,
      [account.id, calendarDate()],
    );
    return rowCount;
  });
  console.info(`Demo account is ready. Added ${added} sample readings.`);
} catch (error) {
  if (error instanceof SeedError || error instanceof ConfigError) console.error(error.message);
  else {
    console.error('Could not seed demo data. Check the database settings and permissions.');
    logFailure('seed_failed', error);
  }
  process.exitCode = 1;
} finally {
  await db?.end();
}
