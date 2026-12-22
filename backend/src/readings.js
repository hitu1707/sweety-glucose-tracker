import { Router } from 'express';
import { calendarDate, slots } from '../../shared/readings.js';
import { HttpError } from './http-error.js';

const readingColumns = "id, to_char(reading_date, 'YYYY-MM-DD') AS date, slot, value";

function validateDate(date, today) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) {
    throw new HttpError(400, 'Choose a valid date.', 'date');
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new HttpError(400, 'Choose a valid date.', 'date');
  }
  if (date > today) throw new HttpError(400, 'Date cannot be in the future.', 'date');
  return date;
}

function validateReading(body, today) {
  const date = validateDate(body?.date, today);
  const slot = slots.find(({ id }) => id === body?.slot);
  if (!slot) throw new HttpError(400, 'Choose a time slot.', 'slot');

  const value = body.value;
  if (value == null || (typeof value === 'string' && !value.trim())) {
    throw new HttpError(400, 'Please enter a glucose value.', 'value');
  }
  // Number inputs arrive as strings in the web form. Accept plain base-10 integers.
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(number) || number < 40 || number > 600) {
    throw new HttpError(400, 'Enter a whole number between 40 and 600 mg/dl.', 'value');
  }
  return { date, slot, value: number };
}

function readingId(value) {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || id > 2147483647) throw new HttpError(404, 'Reading not found.');
  return id;
}

function reportRange(date, period) {
  const monthStart = `${date.slice(0, 7)}-01`;
  if (period === 'daily') return { start: date, end: date };
  if (period === 'month-to-date') return { start: monthStart, end: date };
  if (period === 'monthly') {
    const lastDay = new Date(Date.parse(`${monthStart}T00:00:00Z`) - 86_400_000);
    const end = lastDay.toISOString().slice(0, 10);
    return { start: `${end.slice(0, 7)}-01`, end };
  }
  throw new HttpError(400, 'Choose a valid report period.');
}

async function changeReading(db, userId, operation) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Serialize a user's writes so the count and slot checks see the previous write.
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function writeReading(db, userId, reading, id = null) {
  return changeReading(db, userId, async (client) => {
    if (id !== null) {
      const existing = await client.query('SELECT id FROM readings WHERE user_id = $1 AND id = $2', [userId, id]);
      if (!existing.rowCount) throw new HttpError(404, 'Reading not found.');
    }

    const { date, slot, value } = reading;
    const { rows } = await client.query(
      `SELECT slot FROM readings
       WHERE user_id = $1 AND reading_date = $2 AND id IS DISTINCT FROM $3`,
      [userId, date, id],
    );
    if (rows.length === slots.length) throw new HttpError(409, 'You can add only 4 readings per day.', 'slot');
    if (rows.some((row) => row.slot === slot.id)) {
      throw new HttpError(409, `You already have ${slot.id === 1 ? 'a' : 'an'} ${slot.label} reading for this date.`, 'slot');
    }

    const values = [userId, date, slot.id, value];
    const result = id === null
      ? await client.query(
        `INSERT INTO readings (user_id, reading_date, slot, value) VALUES ($1, $2, $3, $4)
         RETURNING ${readingColumns}`, values,
      )
      : await client.query(
        `UPDATE readings SET reading_date = $2, slot = $3, value = $4
         WHERE user_id = $1 AND id = $5 RETURNING ${readingColumns}`, [...values, id],
      );
    return result.rows[0];
  });
}

export function readingRoutes(db, clock) {
  const router = Router();

  router.use((req, res, next) => {
    const timeZone = req.get('X-Time-Zone') || 'UTC';
    try {
      req.today = calendarDate(clock(), timeZone);
    } catch (error) {
      if (error instanceof RangeError) throw new HttpError(400, 'Browser time zone is invalid.');
      throw error;
    }
    next();
  });

  router.post('/readings', async (req, res) => {
    const reading = await writeReading(db, req.user.id, validateReading(req.body, req.today));
    res.status(201).json({ reading });
  });

  router.patch('/readings/:id', async (req, res) => {
    const id = readingId(req.params.id);
    const reading = await writeReading(db, req.user.id, validateReading(req.body, req.today), id);
    res.json({ reading });
  });

  router.delete('/readings/:id', async (req, res) => {
    const id = readingId(req.params.id);
    await changeReading(db, req.user.id, async (client) => {
      const { rowCount } = await client.query('DELETE FROM readings WHERE user_id = $1 AND id = $2', [req.user.id, id]);
      if (!rowCount) throw new HttpError(404, 'Reading not found.');
    });
    res.status(204).end();
  });

  router.get('/reports', async (req, res) => {
    const date = validateDate(req.query.date ?? req.today, req.today);
    const period = req.query.period ?? 'daily';
    const range = reportRange(date, period);
    const daily = period === 'daily';
    const { rows: [report] } = await db.query(
      `SELECT count(*)::integer AS count, max(value) AS highest, min(value) AS lowest,
              round(avg(value), 1)::float AS average,
              CASE WHEN $4::boolean THEN coalesce(json_agg(
                json_build_object('id', id, 'date', to_char(reading_date, 'YYYY-MM-DD'), 'slot', slot, 'value', value)
                ORDER BY slot
              ), '[]'::json) END AS readings
       FROM readings WHERE user_id = $1 AND reading_date BETWEEN $2 AND $3`,
      // January of year 1 has no readings in the preceding (BC) month.
      [req.user.id, range.start.startsWith('0000') ? null : range.start,
        range.end.startsWith('0000') ? null : range.end, daily],
    );
    const { readings, ...stats } = report;
    res.json({ period, range, stats, ...(daily ? { readings } : {}) });
  });

  return router;
}
