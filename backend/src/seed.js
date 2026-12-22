import bcrypt from 'bcryptjs';
import { calendarDate } from '../../shared/readings.js';
import { createPool } from './database.js';

const demoEmail = 'demo@sweety.example';
const demoPassword = 'SweetyDemo2026!';
const db = createPool();
let client;

try {
  const passwordHash = await bcrypt.hash(demoPassword, 10);
  client = await db.connect();
  await client.query('BEGIN');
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
    throw new Error('The demo email is already used by another account. Use a fresh local database to load demo data.');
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
  await client.query('COMMIT');
  console.log(`Demo account ${demoEmail} is ready. Added ${rowCount} sample readings.`);
} catch (error) {
  if (client) await client.query('ROLLBACK');
  throw error;
} finally {
  client?.release();
  await db.end();
}
