import { withTransaction } from './database.js';

const readingColumns = "public_id AS id, to_char(reading_date, 'YYYY-MM-DD') AS date, slot, value";

function userReadingWrites(client, userId) {
  return {
    async exists(id) {
      const { rowCount } = await client.query('SELECT 1 FROM readings WHERE user_id = $1 AND public_id = $2', [userId, id]);
      return rowCount > 0;
    },

    async findSlotsForDate(date, excludingId) {
      const { rows } = await client.query(
        `SELECT slot FROM readings
         WHERE user_id = $1 AND reading_date = $2 AND public_id IS DISTINCT FROM $3`,
        [userId, date, excludingId],
      );
      return rows.map(({ slot }) => slot);
    },

    async insert({ date, slot, value }) {
      const { rows: [reading] } = await client.query(
        `INSERT INTO readings (user_id, reading_date, slot, value) VALUES ($1, $2, $3, $4)
         RETURNING ${readingColumns}`,
        [userId, date, slot, value],
      );
      return reading;
    },

    async update(id, { date, slot, value }) {
      const { rows: [reading] } = await client.query(
        `UPDATE readings SET reading_date = $2, slot = $3, value = $4
         WHERE user_id = $1 AND public_id = $5 RETURNING ${readingColumns}`,
        [userId, date, slot, value, id],
      );
      return reading;
    },

    async remove(id) {
      const { rowCount } = await client.query('DELETE FROM readings WHERE user_id = $1 AND public_id = $2', [userId, id]);
      return rowCount > 0;
    },
  };
}

export function createReadingRepository(db) {
  return {
    withUserWrite(userId, operation) {
      return withTransaction(db, async (client) => {
        // Keep the slot checks and the write together when requests overlap.
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
        return operation(userReadingWrites(client, userId));
      });
    },

    async summarize(userId, range, includeReadings) {
      // January of year 1 has no readings in the preceding (BC) month.
      const start = range.start.startsWith('0000') ? null : range.start;
      const end = range.end.startsWith('0000') ? null : range.end;
      const { rows: [report] } = await db.query(
        `SELECT count(*)::integer AS count, max(value) AS highest, min(value) AS lowest,
                round(avg(value), 1)::float AS average,
                CASE WHEN $4::boolean THEN coalesce(json_agg(
                  json_build_object('id', public_id, 'date', to_char(reading_date, 'YYYY-MM-DD'), 'slot', slot, 'value', value)
                  ORDER BY slot
                ), '[]'::json) END AS readings
         FROM readings WHERE user_id = $1 AND reading_date BETWEEN $2 AND $3`,
        [userId, start, end, includeReadings],
      );
      return report;
    },
  };
}
